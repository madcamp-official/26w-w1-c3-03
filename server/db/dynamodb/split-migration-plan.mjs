import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { dayMs, dayOf, shard, ttl } from "./model.mjs";
import { boardCounts } from "./board-model.mjs";
import { splitMessageMetric } from "./split-admin-report.mjs";
import { sqliteTables } from "./sqlite-table-schema.mjs";
import { rankedGames } from "../../games/rankingRules.mjs";
import { isPlayedGame } from "../../games/playedGames.mjs";

export const migrationVersion = 1;
const hex = (value, length) => typeof value === "string" && value.length === length && /^[a-f0-9]+$/.test(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
function requireData(condition, label) {
  if (!condition) throw new Error("Invalid source " + label);
}
function group(rows, key) {
  const result = new Map();
  for (const row of rows) {
    const id = key(row);
    if (!result.has(id)) result.set(id, []);
    result.get(id).push(row);
  }
  return result;
}
const sum = values => values.reduce((a, b) => {
  const total = a + b;
  requireData(count(total), "counter");
  return total;
}, 0);
export function canonical(value) {
  if (value instanceof Uint8Array) return ["binary", Buffer.from(value).toString("base64")];
  if (value instanceof Set) return ["set", [...value].map(canonical).sort()];
  if (Array.isArray(value)) return ["array", value.map(canonical)];
  if (value && typeof value === "object") return ["object", Object.keys(value).sort()
    .filter(key => value[key] !== undefined).map(key => [key, canonical(value[key])])];
  return value;
}
export const equivalent = (a, b) => isDeepStrictEqual(canonical(a), canonical(b));
export const keyOf = (table, item) => Object.fromEntries(sqliteTables[table].map(name => [name, item[name]]));
export const keyId = (table, item) => JSON.stringify(Object.values(keyOf(table, item)));

const selection = {
  SYSTEM: "PK SK entityType schemaVersion boardVersion",
  MIGRATION: "PK SK entityType status",
  ACCOUNT: "PK SK entityType username salt passwordHash isAdmin registeredAt lastLoginAt authVersion passwordVersion sessionSetVersion",
  MEMBER: "PK SK entityType accountKey username isAdmin registeredAt lastLoginAt authVersion",
  SESSION: "PK SK entityType accountKey username expiresAt authVersion",
  SESSION_REF: "PK SK entityType accountKey username expiresAt authVersion",
  ALBUM: "PK SK entityType cats",
  ALBUM_IMPORT: "PK SK entityType digest importedAt",
  ALBUM_MEET: "PK SK entityType createdAt expiresAt",
  ACHIEVEMENT_SOURCE: "PK SK entityType clicks wins spins version",
  ACHIEVEMENT_TOTALS: "PK SK entityType clicks wins spins secrets",
  ROOM: "PK SK entityType roomId startedAt endedAt status legacyId messageCount",
  PARTICIPANT: "PK SK entityType participantId clientIdHash nickname legacyId",
  MESSAGE: "PK SK entityType participantId sentAt",
  METRIC: "PK SK entityType messages rooms signups participants completed durationMs",
  VISITOR: "PK SK entityType",
  BOARD_POST: "PK SK entityType id parent category title body author cat created replies hasPhoto",
  BOARD_COMMENT: "PK SK entityType id parent category title body author cat created replyTo",
  BOARD_FEED: "PK SK entityType id",
  BOARD_PHOTO: "PK SK entityType photo",
  BOARD_REACTION: "PK SK entityType entry emojis version",
  BOARD_SEQUENCE: "PK SK entityType next",
  BOARD_RATE: "PK SK entityType recent version",
  DAILY_WORD: "PK SK entityType word",
  DAILY_PLAY: "PK SK entityType day browser username startedAt guessedAt solvedAt guesses version name",
  DAILY_ACCOUNT: "PK SK entityType browser",
  GAME_SCORE: "PK SK entityType name member score createdAt",
  GAME_PLAY: "PK SK entityType mode game plays",
  ADMIN_EVENT: "PK SK entityType created_at actor action target",
  CLIENT_ERROR: "PK SK entityType sequence eventId created_at kind retry build browser line column_no operation status reason retries",
  SERVER_ERROR: "PK SK entityType sequence eventId created_at area operation code",
  SEQUENCE: "PK SK entityType next",
};
const knownType = value => Object.hasOwn(selection, value);
export function selectedFields(type) {
  requireData(knownType(type), "entity type");
  return selection[type].split(" ");
}
export function sourceProjection(emojis) {
  const names = [...new Set([...Object.values(selection).flatMap(value => value.split(" ")),
    ...Array.from({ length: 24 }, (_, h) => "h" + h),
    ...emojis.map(emoji => "reaction_" + emoji)])];
  const aliases = names.map((_, index) => "#p" + index);
  return { ProjectionExpression: aliases.join(", "),
    ExpressionAttributeNames: Object.fromEntries(aliases.map((alias, index) => [alias, names[index]])) };
}

export function planIdentity(byType, put, now) {
  const profiles = new Map();
  for (const row of byType("ACCOUNT")) {
    const username = row.username?.toLowerCase();
    requireData(/^[a-zA-Z0-9_]{4,20}$/.test(row.username) && row.PK === "ACCOUNT#" + username && row.SK === "PROFILE" &&
      row.salt instanceof Uint8Array && row.salt.length === 16 &&
      row.passwordHash instanceof Uint8Array && row.passwordHash.length === 32 &&
      typeof row.isAdmin === "boolean" && [row.authVersion, row.passwordVersion, row.sessionSetVersion].every(count) &&
      [row.registeredAt, row.lastLoginAt].every(value => value == null || count(value)), "account");
    profiles.set(row.PK, row);
    put("accounts", { username, displayUsername: row.username, salt: row.salt, password_hash: row.passwordHash,
      authVersion: row.authVersion, passwordVersion: row.passwordVersion, sessionSetVersion: row.sessionSetVersion });
    put("account_activity", { username, registered_at: row.registeredAt ?? null, last_login: row.lastLoginAt ?? null });
    if (row.isAdmin) put("administrators", { username });
  }
  function owner(pk) {
    const profile = profiles.get(pk);
    requireData(profile, "account relationship");
    return profile;
  }
  for (const row of byType("MEMBER")) {
    const profile = owner(row.accountKey);
    requireData(row.SK === row.accountKey &&
      ["username", "isAdmin", "registeredAt", "lastLoginAt", "authVersion"].every(key => row[key] === profile[key]), "member directory");
  }
  const refs = new Map(byType("SESSION_REF").map(ref => [ref.PK + "\0" + ref.SK, ref]));
  const liveSessions = new Set();
  for (const row of byType("SESSION")) {
    const token_hash = row.PK.slice("SESSION#".length);
    requireData(row.PK.startsWith("SESSION#") && hex(token_hash, 64) && row.SK === "META" &&
      count(row.expiresAt) && count(row.authVersion), "session");
    if (row.expiresAt <= now) continue;
    const account = owner(row.accountKey);
    if (account.authVersion !== row.authVersion) continue;
    const refKey = row.accountKey + "\0" + row.PK;
    const ref = refs.get(refKey);
    requireData(ref && ["accountKey", "username", "authVersion", "expiresAt"].every(key => ref[key] === row[key]) &&
      row.username.toLowerCase() === account.username.toLowerCase(), "active session reference");
    liveSessions.add(refKey);
    put("sessions", { token_hash, username: account.username.toLowerCase(), expires_at: row.expiresAt,
      authVersion: row.authVersion, ttlExpiresAt: ttl(row.expiresAt) });
  }
  for (const [refKey, ref] of refs) {
    if (ref.expiresAt > now && owner(ref.PK).authVersion === ref.authVersion) {
      requireData(liveSessions.has(refKey), "orphan active session reference");
    }
  }
  return owner;
}

export function planProgress(byType, put, owner, now, { catCount, secretIds }) {
  for (const row of byType("ALBUM")) {
    const username = owner(row.PK).username.toLowerCase();
    requireData(row.SK === "ALBUM" && row.cats && !Array.isArray(row.cats), "album");
    for (const [index, cat] of Object.entries(row.cats)) {
      const number = Number(index);
      requireData(String(number) === index && count(number) && number < catCount && count(cat.first) &&
        count(cat.count) && cat.count > 0 && typeof cat.unread === "boolean", "album entry");
      put("cat_album", { username, cat: number, first_met: cat.first, encounters: cat.count, unread: Number(cat.unread), version: 1 });
    }
  }
  for (const row of byType("ALBUM_IMPORT")) {
    requireData(hex(row.digest, 64) && row.SK === "IMPORT#" + row.digest, "album import");
    put("album_imports", { username: owner(row.PK).username.toLowerCase(), digest: row.digest, imported_at: row.importedAt ?? null });
  }
  for (const row of byType("ALBUM_MEET")) {
    const request_id = row.SK.slice(5);
    requireData(row.SK.startsWith("MEET#") && hex(request_id, 32) && count(row.createdAt) && count(row.expiresAt), "album encounter");
    if (row.expiresAt > now) put("album_encounters", { username: owner(row.PK).username.toLowerCase(), request_id,
      created_at: row.createdAt, expires_at: row.expiresAt, ttlExpiresAt: ttl(row.expiresAt) });
  }
  const fields = ["clicks", "wins", "spins"];
  const sources = group(byType("ACHIEVEMENT_SOURCE"), row => row.PK);
  const totals = new Map(byType("ACHIEVEMENT_TOTALS").map(row => [row.PK, row]));
  for (const pk of new Set([...sources.keys(), ...totals.keys()])) {
    const username = owner(pk).username.toLowerCase();
    const summary = totals.get(pk);
    requireData(summary?.SK === "ACHIEVEMENT#TOTALS", "achievement summary");
    const rows = sources.get(pk) ?? [];
    for (const row of rows) {
      const source = row.SK.slice("ACHIEVEMENT#SOURCE#".length);
      requireData(row.SK.startsWith("ACHIEVEMENT#SOURCE#") && hex(source, 32) && fields.every(field => count(row[field])),
        "achievement source");
      put("achievement_counts", { username, source, clicks: row.clicks, wins: row.wins, spins: row.spins, version: row.version ?? 1 });
    }
    requireData(fields.every(field => summary[field] === sum(rows.map(row => row[field]))), "achievement totals");
    for (const secret of summary.secrets ?? []) {
      requireData(secretIds.has(secret), "achievement secret");
      put("achievement_secrets", { username, secret });
    }
  }
}

export function planRooms(byType, put) {
  const rooms = new Map(), participants = new Map();
  for (const row of byType("ROOM")) {
    requireData(row.PK === "ROOM#" + row.roomId && typeof row.roomId === "string" && row.roomId.length &&
      row.SK === "META" && count(row.startedAt) && ["ACTIVE", "CLOSED", "EXPIRED", "INTERRUPTED"].includes(row.status) &&
      (row.endedAt == null || count(row.endedAt) && row.endedAt >= row.startedAt) &&
      (row.messageCount === undefined || count(row.messageCount)), "room");
    rooms.set(row.PK, row);
  }
  for (const row of byType("PARTICIPANT")) {
    requireData(rooms.has(row.PK) && typeof row.participantId === "string" && row.participantId.length &&
      row.SK === "PARTICIPANT#" + row.participantId && hex(row.clientIdHash, 64) &&
      typeof row.nickname === "string" && row.nickname.length > 0, "participant");
    participants.set(row.PK + "\0" + row.participantId, row);
    put("participants", { id: row.participantId, room_id: rooms.get(row.PK).roomId, client_id_hash: row.clientIdHash,
      nickname: row.nickname, legacy_id: row.legacyId });
  }

  const daily = new Map();
  for (const row of byType("METRIC")) {
    const metric = splitMessageMetric(row);
    if (metric) { daily.set(row.PK, metric.message_count); put("rooms", metric); }
  }
  const rowsByRoom = new Map(), rowsByDay = new Map();
  for (const row of byType("MESSAGE")) {
    const room = rooms.get(row.PK);
    requireData(room && row.SK.startsWith("MESSAGE#") && participants.has(row.PK + "\0" + row.participantId) &&
      count(row.sentAt) && row.sentAt >= room.startedAt, "message metadata");
    rowsByRoom.set(row.PK, 1 + (rowsByRoom.get(row.PK) ?? 0));
    const key = "METRIC#" + dayOf(row.sentAt) + "#" + shard(room.roomId);
    rowsByDay.set(key, (rowsByDay.get(key) ?? 0) + 1);
  }
  for (const [key, n] of rowsByDay) requireData(n <= (daily.get(key) ?? 0), "legacy message daily bucket");
  const daysTotal = sum([...daily.values()]);
  const counts = [...rooms.values()].map(room => ({
    room, legacy: rowsByRoom.get(room.PK) ?? 0, counter: room.messageCount ?? 0,
  }));
  const additive = sum(counts.map(x => x.legacy + x.counter));
  const alreadyIncluded = sum(counts.map(x => Math.max(x.legacy, x.counter)));
  // A former writer saved MESSAGE rows. The count-only writer increments room counters.
  // Accept historical counters that already cover their rows only if the totals prove it.
  const policy = daysTotal === additive ? "rows-plus-counters" :
    daysTotal === alreadyIncluded && counts.every(x => !x.counter || x.counter >= x.legacy) ? "counter-includes-rows" : null;
  requireData(policy, "room and daily message totals disagree");
  for (const { room, legacy, counter } of counts) {
    put("rooms", { id: room.roomId, started_at: room.startedAt, ended_at: room.endedAt ?? null,
      status: room.status === "ACTIVE" ? "INTERRUPTED" : room.status, legacy_id: room.legacyId,
      message_count: policy === "rows-plus-counters" ? legacy + counter : Math.max(legacy, counter) });
  }
  return { omittedMessageRows: byType("MESSAGE").length, preservedMessageCount: daysTotal, messageCountPolicy: policy };
}

function checkReportTotals(byType) {
  const expected = new Map(), original = new Map(), visitors = new Map();
  const fields = ["rooms", "signups", "participants", "completed", "durationMs",
    ...Array.from({ length: 24 }, (_, h) => "h" + h)];
  function add(target, date, field, value = 1) {
    const totals = target.get(date) ?? {};
    totals[field] = sum([totals[field] ?? 0, value]);
    target.set(date, totals);
  }
  const dates = new Map();
  for (const room of byType("ROOM")) {
    const date = dayOf(room.startedAt);
    dates.set(room.PK, date);
    add(expected, date, "rooms");
    add(expected, date, "h" + new Date(room.startedAt + 9 * 3600000).getUTCHours());
    if (room.endedAt != null) {
      add(expected, date, "completed");
      add(expected, date, "durationMs", room.endedAt - room.startedAt);
    }
  }
  for (const account of byType("ACCOUNT")) {
    if (account.registeredAt != null) add(expected, dayOf(account.registeredAt), "signups");
  }
  for (const participant of byType("PARTICIPANT")) {
    const date = dates.get(participant.PK);
    const unique = visitors.get(date) ?? new Set();
    unique.add(participant.clientIdHash);
    visitors.set(date, unique);
  }
  for (const [date, unique] of visitors) add(expected, date, "participants", unique.size);
  for (const row of byType("METRIC")) {
    const match = /^METRIC#(\d{4}-\d{2}-\d{2})#(?:0[0-9]|1[0-5])$/.exec(row.PK);
    requireData(match && row.SK === "COUNTS", "daily metric key");
    for (const field of fields) {
      requireData(row[field] === undefined || count(row[field]), "daily metric value");
      add(original, match[1], field, row[field] ?? 0);
    }
  }
  for (const date of new Set([...expected.keys(), ...original.keys()])) {
    requireData(fields.every(field => (expected.get(date)?.[field] ?? 0) === (original.get(date)?.[field] ?? 0)),
      "daily room, signup or visitor totals disagree");
  }
}

export function planBoard(byType, put, now, { boardGroups, boardEmojis, boardReactionLimit, catCount }) {
  const posts = new Map(), entries = new Map();
  const photos = new Map(byType("BOARD_PHOTO").map(row => [row.PK, row]));
  for (const row of byType("BOARD_POST")) {
    requireData(row.id > 0 && count(row.id) && row.PK === "BOARD#POST#" + row.id &&
      row.SK === "META" && row.parent == null && boardGroups.includes(row.category) && typeof row.title === "string", "board post");
    posts.set(row.PK, row);
  }
  const comments = group(byType("BOARD_COMMENT"), row => row.PK);
  for (const row of byType("BOARD_COMMENT")) {
    requireData(row.id > 0 && count(row.id) && posts.get(row.PK)?.id === row.parent &&
      row.SK === "COMMENT#" + String(row.id).padStart(16, "0"), "board comment");
  }
  const allEntries = [...posts.values(), ...byType("BOARD_COMMENT")];
  for (const row of allEntries) {
    requireData(!entries.has(row.id) && count(row.cat) && row.cat < catCount && hex(row.author, 64) && count(row.created) &&
      typeof row.body === "string", "board entry");
    entries.set(row.id, row);
  }
  const reactions = new Map();
  for (const row of byType("BOARD_REACTION")) {
    const match = /^REACTION#([a-f0-9]{64})#(\d{16})$/.exec(row.SK);
    const entry = entries.get(row.entry);
    requireData(match && Number(match[2]) === row.entry && entry?.PK === row.PK && Array.isArray(row.emojis) &&
      row.emojis.length <= boardReactionLimit && row.emojis.length === new Set(row.emojis).size &&
      row.emojis.every(emoji => boardEmojis.includes(emoji)), "board reaction");
    const author = match[1], aggregate = reactions.get(row.entry) ?? {};
    for (const emoji of row.emojis) {
      put("board_reactions", { entry: String(row.entry), author_emoji: author + "#" + emoji,
        entry_id: row.entry, post_id: entry.parent ?? entry.id, author, emoji });
      aggregate["reaction_" + emoji] = (aggregate["reaction_" + emoji] ?? 0) + 1;
    }
    reactions.set(row.entry, aggregate);
    put("board_entries", { id: "REACTION#" + row.entry + "#" + author, emojis: row.emojis, version: row.version ?? 1 });
  }
  for (const row of allEntries) {
    const isPost = row.entityType === "BOARD_POST";
    const aggregates = reactions.get(row.id) ?? {};
    const saved = boardCounts(row);
    requireData(Object.entries(saved).every(([emoji, n]) => boardEmojis.includes(emoji) && n === (aggregates["reaction_" + emoji] ?? 0)) &&
      Object.entries(aggregates).every(([key, n]) => saved[key.slice("reaction_".length)] === n), "board reaction aggregate");
    const hasPhoto = photos.has(row.PK);
    const replies = comments.get(row.PK)?.length ?? 0;
    if (isPost) requireData(row.replies === replies && (row.hasPhoto === undefined || row.hasPhoto === hasPhoto), "board post metadata");
    if (row.replyTo != null) {
      const parent = entries.get(row.replyTo);
      requireData(!isPost && count(row.replyTo) && row.replyTo > 0 && row.replyTo < row.id &&
        (!parent || parent.parent === row.parent && parent.replyTo == null), "board reply target");
      put("board_reply_targets", { id: String(row.id), reply_to: row.replyTo });
    }
    put("board_entries", { id: (isPost ? "POST#" : "COMMENT#") + row.id, entry_id: row.id,
      kind: isPost ? "post" : "comment", parent: row.parent ?? null, category: row.category ?? null, title: row.title ?? null,
      body: row.body, author: row.author, cat: row.cat, created: row.created, ...aggregates,
      ...(isPost && { replies, hasPhoto }), ...(row.replyTo != null && { replyTo: row.replyTo }) });
  }
  for (const [pk, row] of photos) {
    requireData(posts.has(pk) && row.SK === "PHOTO" && typeof row.photo === "string", "board photo");
    put("board_photos", { id: String(posts.get(pk).id), photo: row.photo });
  }
  const feeds = new Set(byType("BOARD_FEED").map(row => JSON.stringify([row.PK, row.SK, row.id])));
  for (const row of posts.values()) for (const category of ["ALL", row.category]) {
    requireData(feeds.delete(JSON.stringify(["BOARD#FEED#" + category, "ENTRY#" + String(row.id).padStart(16, "0"), row.id])), "board feed");
  }
  requireData(!feeds.size, "orphan board feed");
  const sequences = byType("BOARD_SEQUENCE");
  const highest = allEntries.reduce((max, row) => Math.max(max, row.id), 0);
  requireData(sequences.length === 1 && sequences[0].PK === "BOARD#SYSTEM" && sequences[0].SK === "SEQUENCE" &&
    count(sequences[0].next) && sequences[0].next >= highest, "board sequence");
  put("board_entries", { id: "SYSTEM#SEQUENCE", next: sequences[0].next });
  for (const row of byType("BOARD_RATE")) {
    const author = row.PK.slice("BOARD#AUTHOR#".length);
    requireData(row.PK.startsWith("BOARD#AUTHOR#") && hex(author, 64) && row.SK === "RATE" &&
      Array.isArray(row.recent) && row.recent.every(count), "board rate");
    const recent = row.recent.filter(time => time > now - 60000);
    if (recent.length) put("board_entries", { id: "RATE#" + author, recent, version: row.version ?? 1,
      ttlExpiresAt: ttl(Math.max(...recent) + 60000) });
  }
}

export function planDailyAndLogs(byType, put, owner, now) {
  const days = new Set();
  for (const row of byType("DAILY_WORD")) {
    requireData(row.PK === "DAILY#WORDS" && /^\d{4}-\d{2}-\d{2}$/.test(row.SK) && typeof row.word === "string", "daily word");
    days.add(row.SK);
    put("daily_words", { day: row.SK, word: row.word });
  }
  const links = new Map(byType("DAILY_ACCOUNT").map(row => [row.PK + "\0" + row.SK, row]));
  for (const row of byType("DAILY_PLAY")) {
    requireData(days.has(row.day) && row.PK === "DAILY#" + row.day && hex(row.browser, 64) && row.SK === "PLAY#" + row.browser &&
      count(row.startedAt) && Array.isArray(row.guesses) && [row.guessedAt, row.solvedAt].every(value => value == null || count(value)),
    "daily play");
    const username = row.username == null ? null : owner("ACCOUNT#" + row.username.toLowerCase()).username;
    if (username) {
      const browser = "ACCOUNT#" + username.toLowerCase(), key = row.PK + "\0" + browser;
      requireData(links.get(key)?.browser === row.browser, "daily account link");
      links.delete(key);
      put("daily_plays", { day: row.day, browser, linkedBrowser: row.browser });
    }
    put("daily_plays", { day: row.day, browser: row.browser, username, startedAt: row.startedAt,
      guessedAt: row.guessedAt ?? null, solvedAt: row.solvedAt ?? null, guesses: row.guesses, version: row.version ?? 1,
      ...(row.name != null && { name: row.name }) });
  }
  requireData(!links.size, "orphan daily account link");
  for (const row of byType("ADMIN_EVENT")) {
    requireData(row.PK === "LOG#ADMIN" && row.SK.startsWith("EVENT#") && count(row.created_at), "admin event");
    put("admin_events", { id: row.SK, created_at: row.created_at, actor: row.actor, action: row.action, target: row.target });
  }
  const seq = new Map();
  for (const row of byType("SEQUENCE")) {
    requireData(["LOG#CLIENT", "LOG#SERVER"].includes(row.PK) && row.SK === "SEQUENCE" && count(row.next), "log sequence");
    seq.set(row.PK, row.next);
  }
  for (const [kind, table, maximum] of [["CLIENT", "client_errors", 5000], ["SERVER", "server_events", 100]]) {
    const logKey = "LOG#" + kind, next = seq.get(logKey) ?? 0;
    if (seq.has(logKey)) put(table, { id: "SYSTEM#SEQUENCE", sequence: next });
    for (const row of byType(kind + "_ERROR")) {
      requireData(row.PK === logKey && count(row.sequence) && row.sequence > 0 && row.sequence <= next &&
        row.SK === "SLOT#" + String(row.sequence % maximum).padStart(4, "0") && count(row.created_at), "log slot");
      if (kind === "CLIENT" && row.created_at + 7 * dayMs <= now) continue;
      const common = { id: row.SK, sequence: row.sequence, eventId: row.eventId ?? row.SK, created_at: row.created_at };
      if (kind === "SERVER") put(table, { ...common, area: row.area, operation: row.operation, code: row.code });
      else {
        const expiry = ttl(row.created_at + 7 * dayMs);
        put(table, { ...common, kind: row.kind, retry: row.retry, build: row.build ?? null, browser: row.browser, line: row.line,
          column_no: row.column_no, ttlExpiresAt: expiry });
        if (row.operation != null) put("album_error_details", { error_id: row.SK, eventId: common.eventId, operation: row.operation,
          status: row.status, reason: row.reason, retries: row.retries, ttlExpiresAt: expiry });
      }
    }
  }
}

export function planRanking(byType, put, owner) {
  for (const row of byType("GAME_SCORE")) {
    const game = row.PK.slice("RANKING#".length), by = row.SK.slice("SCORE#".length);
    requireData(row.PK.startsWith("RANKING#") && rankedGames.includes(game) && row.SK.startsWith("SCORE#") &&
      typeof row.name === "string" && row.name.length > 0 && typeof row.member === "boolean" &&
      count(row.score) && row.score > 0 && count(row.createdAt), "game score");
    if (row.member) {
      requireData(by === "account:" + row.name.toLowerCase(), "game score owner");
      owner("ACCOUNT#" + row.name.toLowerCase());
    } else {
      requireData(/^browser:[a-f0-9]{64}:/.test(by) && by.slice(73) === row.name.toLowerCase(), "game score owner");
    }
    put("game_scores", { game, owner: by, name: row.name, member: row.member, score: row.score, createdAt: row.createdAt });
  }
}

export function planGamePlays(byType, put) {
  for (const { PK, SK, mode, game, plays } of byType("GAME_PLAY")) {
    const day = PK.slice("PLAYS#".length);
    requireData(PK.startsWith("PLAYS#") && /^\d{4}-\d{2}-\d{2}$/.test(day) && isPlayedGame(mode, game) &&
      SK === mode + "#" + game && count(plays) && plays > 0, "game play");
    put("game_plays", { day, mode_game: SK, mode, game, plays });
  }
}

export function planSplitMigration(rows, { source, now, ...rules }) {
  requireData(typeof source === "string" && source.length > 0 && count(now), "migration origin");
  const keys = new Set();
  for (const row of rows) {
    const id = JSON.stringify([row.PK, row.SK]);
    requireData(typeof row.PK === "string" && typeof row.SK === "string" && !keys.has(id), "key");
    requireData(knownType(row.entityType) && (row.SK.startsWith("MESSAGE#") === (row.entityType === "MESSAGE")), "entity type");
    keys.add(id);
  }
  const types = group(rows, row => row.entityType);
  const byType = name => types.get(name) ?? [];
  const schemas = byType("SYSTEM");
  requireData(schemas.length === 1 && schemas[0].PK === "SYSTEM" && schemas[0].SK === "SCHEMA" &&
    schemas[0].schemaVersion === 1 && schemas[0].boardVersion === 1 &&
    byType("MIGRATION").every(row => row.PK === "SYSTEM" && row.SK === "MIGRATION" && row.status === "COMPLETE"), "schema marker");
  const tables = Object.fromEntries(Object.keys(sqliteTables).map(table => [table, new Map()]));
  function put(table, item) {
    const key = keyId(table, item);
    requireData(Object.values(keyOf(table, item)).every(value => typeof value === "string" ? value.length > 0 : count(value)) &&
      !tables[table].has(key), "duplicate or invalid " + table + " destination key");
    tables[table].set(key, Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined)));
  }
  const owner = planIdentity(byType, put, now);
  planProgress(byType, put, owner, now, rules);
  const chat = planRooms(byType, put);
  checkReportTotals(byType);
  planBoard(byType, put, now, rules);
  planDailyAndLogs(byType, put, owner, now);
  planRanking(byType, put, owner);
  planGamePlays(byType, put);
  const targetRows = Object.entries(tables).flatMap(([table, items]) => [...items.keys()].sort().map(key =>
    [table, canonical(items.get(key))]));
  const sourceCounts = Object.fromEntries([...types.keys()].sort().map(type => [type, byType(type).length]));
  const digest = createHash("sha256").update(JSON.stringify([migrationVersion, source, now, sourceCounts, targetRows])).digest("hex");
  const targetCounts = Object.fromEntries(Object.entries(tables).map(([table, items]) => [table, items.size]));
  return { source, now, digest, sourceCounts, targetCounts, tables, ...chat };
}
