import { createHash } from "node:crypto";
import { boardCount, boardCounts, boardFeed, boardFeedItem, boardId, boardPK, boardReactionSK } from "./board-model.mjs";
import { accountKey, dailyAccountSK, dailyPK, dailyPlay, dailyPlaySK, dailyWords, dayMs, dayOf, directoryItem, gamePlay, gamePlaysPK, gameScore,
  rankingPK, rankingSK, sessionKey, shard, ttl } from "./model.mjs";
import { metricPrefix } from "./split-admin-report.mjs";
import { canonical, equivalent, keyId, planSplitMigration, selectedFields } from "./split-migration-plan.mjs";
import { splitMigrationMarker, sqliteTables } from "./sqlite-table-schema.mjs";

function requireData(condition, label) {
  if (!condition) throw new Error("Invalid split " + label);
}
const itemKey = ({ PK, SK }) => JSON.stringify([PK, SK]);
const system = new Set(["SYSTEM", "MIGRATION"]);

// Keep only live data, in the exact shape that the forward migration would produce for it.
export function liveSplitTables(input, now) {
  const source = name => input[name] ?? [];
  const live = Object.fromEntries(Object.keys(sqliteTables).map(table => [table, new Map()]));
  function put(table, item) {
    const key = keyId(table, item);
    requireData(!live[table].has(key), "duplicate key");
    live[table].set(key, item);
  }
  for (const table of ["accounts", "administrators", "account_activity", "album_imports", "achievement_counts", "achievement_secrets",
    "participants", "daily_words", "daily_plays", "game_scores", "game_plays", "server_events"]) for (const item of source(table)) put(table, item);

  const versions = new Map(source("accounts").map(item => [item.username, item.authVersion]));
  for (const item of source("sessions")) {
    if (item.expires_at > now && versions.get(item.username) === item.authVersion) put("sessions", item);
  }
  // The single table keeps one version per album, not one per cat.
  for (const item of source("cat_album")) put("cat_album", { ...item, version: 1 });
  for (const item of source("album_encounters")) if (item.expires_at > now) put("album_encounters", item);
  for (const item of source("rooms")) {
    if (item.id === splitMigrationMarker.id) continue;
    put("rooms", item.status === "ACTIVE" ? { ...item, status: "INTERRUPTED" } : item);
  }
  for (const item of source("admin_events")) put("admin_events", item.id.startsWith("EVENT#") ? item :
    { ...item, id: "EVENT#" + String(item.created_at).padStart(16, "0") + "#" + item.id });

  const errors = new Map();
  for (const item of source("client_errors")) {
    if (item.id !== "SYSTEM#SEQUENCE" && item.created_at + 7 * dayMs <= now) continue;
    errors.set(item.id, item.eventId);
    put("client_errors", item);
  }
  for (const item of source("album_error_details")) {
    if (item.operation != null && errors.has(item.error_id) && errors.get(item.error_id) === item.eventId) put("album_error_details", item);
  }

  // A deletion is committed once its target is marked, even if its dependent rows still remain.
  const entries = source("board_entries");
  const removed = new Set(entries.filter(item => item.deleting).map(item => item.entry_id));
  for (const item of entries) if (item.kind === "comment" && removed.has(item.parent)) removed.add(item.entry_id);
  for (const item of entries) {
    if (item.kind === "post" || item.kind === "comment") {
      if (removed.has(item.entry_id)) continue;
      const kept = Object.fromEntries(Object.entries(item).filter(([key, value]) => !key.startsWith("reaction_") || value !== 0));
      put("board_entries", { ...kept, parent: item.parent ?? null, category: item.category ?? null, title: item.title ?? null,
        ...(item.kind === "post" && { hasPhoto: item.hasPhoto ?? false }) });
    } else if (item.id.startsWith("REACTION#")) {
      if (!removed.has(Number(item.id.split("#")[1]))) put("board_entries", item);
    } else if (item.id.startsWith("RATE#")) {
      const recent = item.recent.filter(time => time > now - 60000);
      if (recent.length) put("board_entries", { ...item, recent, ttlExpiresAt: ttl(Math.max(...recent) + 60000) });
    } else {
      requireData(item.id === "SYSTEM#SEQUENCE", "board entry");
      put("board_entries", item);
    }
  }
  for (const item of source("board_reactions")) if (!removed.has(item.entry_id)) put("board_reactions", item);
  for (const table of ["board_photos", "board_reply_targets"]) {
    for (const item of source(table)) if (!removed.has(Number(item.id))) put(table, item);
  }
  return live;
}

// The inverse of split-migration-plan.mjs. Existing items supply only what the split tables do not hold.
function toSingleItems(live, { existing, legacyMessages }) {
  const items = new Map();
  function put(PK, SK, item) {
    const row = { ...Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined)), PK, SK, schemaVersion: 1 };
    requireData(!items.has(itemKey(row)), "duplicate single-table key");
    items.set(itemKey(row), row);
  }
  const previous = (PK, SK) => existing.get(itemKey({ PK, SK }));
  const all = table => [...live[table].values()];
  const metrics = new Map();
  function count(date, bucket, fields) {
    const pk = "METRIC#" + date + "#" + bucket, totals = metrics.get(pk) ?? {};
    for (const [name, amount] of Object.entries(fields)) totals[name] = (totals[name] ?? 0) + amount;
    metrics.set(pk, totals);
  }

  const admins = new Set(all("administrators").map(item => item.username));
  const activity = new Map(all("account_activity").map(item => [item.username, item]));
  const profiles = new Map();
  for (const item of all("accounts")) {
    const times = activity.get(item.username);
    requireData(times, "account activity");
    const profile = { entityType: "ACCOUNT", username: item.displayUsername, salt: item.salt, passwordHash: item.password_hash,
      isAdmin: admins.has(item.username), registeredAt: times.registered_at, lastLoginAt: times.last_login,
      authVersion: item.authVersion, passwordVersion: item.passwordVersion, sessionSetVersion: item.sessionSetVersion };
    const pk = accountKey(item.username);
    profiles.set(item.username, profile);
    put(pk, "PROFILE", profile);
    put("MEMBERS#" + shard(item.username), pk, directoryItem(profile));
    if (times.registered_at != null) count(dayOf(times.registered_at), shard(item.username), { signups: 1 });
  }
  const owner = username => {
    requireData(profiles.has(username), "account relationship");
    return accountKey(username);
  };
  for (const item of all("sessions")) {
    const pk = owner(item.username);
    const value = { accountKey: pk, username: profiles.get(item.username).username, authVersion: item.authVersion,
      expiresAt: item.expires_at, ttlExpiresAt: ttl(item.expires_at) };
    put(sessionKey(item.token_hash), "META", { entityType: "SESSION", ...value });
    put(pk, sessionKey(item.token_hash), { entityType: "SESSION_REF", ...value });
  }

  const albums = new Map();
  for (const item of all("cat_album")) {
    const cats = albums.get(item.username) ?? {};
    cats[item.cat] = { first: item.first_met, count: item.encounters, unread: !!item.unread };
    albums.set(item.username, cats);
  }
  for (const [username, cats] of albums) {
    const pk = owner(username);
    put(pk, "ALBUM", { entityType: "ALBUM", cats, version: previous(pk, "ALBUM")?.version ?? 1 });
  }
  for (const item of all("album_imports")) put(owner(item.username), "IMPORT#" + item.digest,
    { entityType: "ALBUM_IMPORT", digest: item.digest, importedAt: item.imported_at });
  for (const item of all("album_encounters")) put(owner(item.username), "MEET#" + item.request_id,
    { entityType: "ALBUM_MEET", createdAt: item.created_at, expiresAt: item.expires_at, ttlExpiresAt: ttl(item.expires_at) });
  const totals = new Map();
  const total = username => {
    if (!totals.has(username)) totals.set(username, { clicks: 0, wins: 0, spins: 0, secrets: new Set() });
    return totals.get(username);
  };
  for (const { username, source, clicks, wins, spins, version } of all("achievement_counts")) {
    put(owner(username), "ACHIEVEMENT#SOURCE#" + source, { entityType: "ACHIEVEMENT_SOURCE", clicks, wins, spins, version });
    for (const [field, value] of Object.entries({ clicks, wins, spins })) total(username)[field] += value;
  }
  for (const item of all("achievement_secrets")) total(item.username).secrets.add(item.secret);
  for (const [username, { secrets, ...counts }] of totals) {
    const pk = owner(username);
    put(pk, "ACHIEVEMENT#TOTALS", { entityType: "ACHIEVEMENT_TOTALS", ...counts, ...(secrets.size && { secrets }),
      version: previous(pk, "ACHIEVEMENT#TOTALS")?.version ?? 1 });
  }

  const dates = new Map();
  for (const item of all("rooms")) {
    if (item.id === "SYSTEM#GAME_TOTALS") continue;
    if (item.id.startsWith(metricPrefix)) {
      const [date, bucket] = item.id.slice(metricPrefix.length).split("#");
      count(date, bucket, { messages: item.message_count });
      continue;
    }
    const pk = "ROOM#" + item.id, date = dayOf(item.started_at);
    // Old chat rows stay in the single table, so its counter holds only the messages without a row.
    const messageCount = item.message_count - (legacyMessages.get(pk) ?? 0);
    requireData(Number.isSafeInteger(messageCount) && messageCount >= 0, "room message count");
    dates.set(item.id, date);
    put(pk, "META", { entityType: "ROOM", roomId: item.id, startedAt: item.started_at, endedAt: item.ended_at ?? null, status: item.status,
      legacyId: item.legacy_id, messageCount: messageCount || previous(pk, "META")?.messageCount === 0 ? messageCount : undefined });
    count(date, shard(item.id), { rooms: 1, ["h" + new Date(item.started_at + 9 * 3600000).getUTCHours()]: 1,
      ...(item.ended_at != null && { completed: 1, durationMs: item.ended_at - item.started_at }) });
  }
  const visitors = new Set();
  for (const item of all("participants")) {
    const date = dates.get(item.room_id);
    requireData(date, "participant room");
    put("ROOM#" + item.room_id, "PARTICIPANT#" + item.id, { entityType: "PARTICIPANT", participantId: item.id,
      clientIdHash: item.client_id_hash, nickname: item.nickname, legacyId: item.legacy_id });
    const bucket = shard(item.client_id_hash), pk = "METRIC#" + date + "#" + bucket, sk = "VISITOR#" + item.client_id_hash;
    if (visitors.has(pk + sk)) continue;
    visitors.add(pk + sk);
    put(pk, sk, { entityType: "VISITOR" });
    count(date, bucket, { participants: 1 });
  }
  for (const [pk, fields] of metrics) put(pk, "COUNTS", { entityType: "METRIC", ...fields });

  const threads = new Map();
  for (const item of all("board_entries")) if (item.kind) threads.set(item.entry_id, item.parent ?? item.entry_id);
  for (const item of all("board_entries")) {
    if (item.id === "SYSTEM#SEQUENCE") put("BOARD#SYSTEM", "SEQUENCE", { entityType: "BOARD_SEQUENCE", next: item.next });
    else if (item.id.startsWith("RATE#")) put("BOARD#AUTHOR#" + item.id.slice("RATE#".length), "RATE",
      { entityType: "BOARD_RATE", recent: item.recent, version: item.version, ttlExpiresAt: item.ttlExpiresAt });
    else if (item.id.startsWith("REACTION#")) {
      const [, id, author] = item.id.split("#"), entry = Number(id);
      requireData(threads.has(entry), "reaction target");
      put(boardPK(threads.get(entry)), boardReactionSK(author, entry),
        { entityType: "BOARD_REACTION", entry, emojis: item.emojis, version: item.version });
    } else {
      const post = item.kind === "post", { parent, category, title, body, author, cat, created, replyTo } = item;
      const counts = Object.fromEntries(Object.entries(boardCounts(item)).map(([emoji, n]) => [boardCount(emoji), n]));
      put(boardPK(threads.get(item.entry_id)), post ? "META" : "COMMENT#" + boardId(item.entry_id), {
        entityType: post ? "BOARD_POST" : "BOARD_COMMENT", id: item.entry_id, parent, category, title, body, author, cat, created, replyTo,
        ...counts, ...(post && { replies: item.replies, hasPhoto: item.hasPhoto }) });
      if (post) for (const feed of [null, category]) put(boardFeed(feed), "ENTRY#" + boardId(item.entry_id), boardFeedItem(item.entry_id));
    }
  }
  for (const item of all("board_photos")) put(boardPK(item.id), "PHOTO", { entityType: "BOARD_PHOTO", photo: item.photo });

  for (const item of all("daily_words")) put(dailyWords, item.day, { entityType: "DAILY_WORD", word: item.word });
  for (const item of all("daily_plays")) {
    if (item.linkedBrowser) put(dailyPK(item.day), dailyAccountSK(item.browser.slice("ACCOUNT#".length)),
      { entityType: "DAILY_ACCOUNT", browser: item.linkedBrowser });
    else put(dailyPK(item.day), dailyPlaySK(item.browser), dailyPlay(item));
  }
  for (const item of all("game_scores")) put(rankingPK(item.game), rankingSK(item.owner), gameScore(item));
  for (const item of all("game_plays")) put(gamePlaysPK(item.day), item.mode_game, gamePlay(item));
  for (const { id, ...event } of all("admin_events")) put("LOG#ADMIN", id, { entityType: "ADMIN_EVENT", ...event });
  const details = new Map(all("album_error_details").map(item => [item.error_id, item]));
  for (const [kind, table] of [["CLIENT", "client_errors"], ["SERVER", "server_events"]]) {
    for (const { id, ...event } of all(table)) {
      if (id === "SYSTEM#SEQUENCE") put("LOG#" + kind, "SEQUENCE", { entityType: "SEQUENCE", next: event.sequence });
      else {
        const { operation, status, reason, retries } = kind === "CLIENT" && details.get(id) || event;
        put("LOG#" + kind, id, { entityType: kind + "_ERROR", ...event, operation, status, reason, retries });
      }
    }
  }
  return items;
}

const timeFields = { ROOM: ["startedAt", "endedAt"], MESSAGE: ["sentAt"], ACCOUNT: ["registeredAt", "lastLoginAt"], ALBUM_IMPORT: ["importedAt"],
  ALBUM_MEET: ["createdAt"], BOARD_POST: ["created"], BOARD_COMMENT: ["created"], DAILY_PLAY: ["startedAt", "guessedAt", "solvedAt"],
  GAME_SCORE: ["createdAt"], ADMIN_EVENT: ["created_at"], CLIENT_ERROR: ["created_at"], SERVER_ERROR: ["created_at"] };
// Rolling back overwrites the single table. Refuse if it received its own new data after the cutover.
export function checkSingleTableIdle(rows, migratedAt) {
  for (const row of rows) for (const field of timeFields[row.entityType] ?? []) {
    if (row[field] > migratedAt) throw new Error("Single table has newer " + row.entityType + " data than the migration");
  }
}

// rows: the current single table. MESSAGE rows need only PK, SK, entityType, participantId and sentAt.
export function planSplitRollback(splitItems, rows, { source, now, ...rules }) {
  const live = liveSplitTables(splitItems, now);
  const existing = new Map(), messages = [], legacyMessages = new Map();
  for (const row of rows) {
    if (row.entityType === "MESSAGE" || row.SK.startsWith("MESSAGE#")) {
      messages.push(row);
      legacyMessages.set(row.PK, 1 + (legacyMessages.get(row.PK) ?? 0));
    } else {
      if (!system.has(row.entityType)) selectedFields(row.entityType);
      existing.set(itemKey(row), row);
    }
  }
  const wanted = toSingleItems(live, { existing, legacyMessages });
  const puts = [], deletes = [], result = [...messages], changes = {};
  const tally = (type, action) => { (changes[type] ??= { added: 0, updated: 0, deleted: 0 })[action]++; };
  for (const [key, item] of wanted) {
    const old = existing.get(key);
    const managed = new Set(selectedFields(item.entityType));
    // Attributes this tool does not know about are kept.
    const next = { ...Object.fromEntries(Object.entries(old ?? {}).filter(([name]) =>
      !managed.has(name) && !name.startsWith("reaction_") && !(item.entityType === "METRIC" && /^h\d+$/.test(name)))), ...item };
    result.push(next);
    if (old && equivalent(old, next)) continue;
    puts.push(next);
    tally(item.entityType, old ? "updated" : "added");
  }
  for (const [key, row] of existing) {
    if (system.has(row.entityType)) result.push(row);
    else if (!wanted.has(key)) {
      deletes.push({ PK: row.PK, SK: row.SK });
      tally(row.entityType, "deleted");
    }
  }
  // Prove the result: migrating it forward again must reproduce every live split item.
  const proof = planSplitMigration(result, { source, now, ...rules });
  for (const [table, items] of Object.entries(live)) {
    const expected = proof.tables[table];
    if (items.size !== expected.size || [...items].some(([key, item]) => !equivalent(expected.get(key), item))) {
      throw new Error("Rollback would not preserve " + table);
    }
  }
  const digest = createHash("sha256").update(JSON.stringify(["rollback", source, now, Object.entries(live).map(([table, items]) =>
    [table, [...items.keys()].sort().map(key => canonical(items.get(key)))])])).digest("hex");
  return { source, now, digest, puts, deletes, changes, keptMessageRows: messages.length,
    splitCounts: Object.fromEntries(Object.entries(live).map(([table, items]) => [table, items.size])) };
}
