import { randomUUID } from "node:crypto";
import { dailyMessageKey } from "../db/dynamodb/split-admin-report.mjs";

// Change migrated split rows in place the way the split server does after a cutover.
export function changeSplitItems(split, { now, later, hash, room }) {
  const ids = { session: "d".repeat(64), room: randomUUID(), event: randomUUID() };
  const account = split.accounts.find(item => item.username === "fixturea");
  split.accounts.push({ ...account, username: "newcomer", displayUsername: "NewComer", authVersion: 0, passwordVersion: 0, sessionSetVersion: 1 });
  split.account_activity.push({ username: "newcomer", registered_at: later, last_login: later });
  const expires_at = later + 3600000;
  split.sessions = split.sessions.filter(item => item.token_hash !== hash);
  split.sessions.push({ token_hash: ids.session, username: "newcomer", expires_at, authVersion: 0, ttlExpiresAt: Math.ceil(expires_at / 1000) });
  split.cat_album.push({ username: "newcomer", cat: 2, first_met: later, encounters: 3, unread: 1, version: 3 });
  split.achievement_counts.push({ username: "newcomer", source: "a".repeat(32), clicks: 5, wins: 1, spins: 0, version: 2 });

  function count(id, amount) {
    const key = dailyMessageKey(later, id), metric = split.rooms.find(item => item.id === key);
    if (metric) metric.message_count += amount;
    else split.rooms.push({ id: key, message_count: amount });
    split.rooms.find(item => item.id === id).message_count += amount;
  }
  split.rooms.push({ id: ids.room, started_at: later, ended_at: null, status: "ACTIVE", message_count: 0 });
  for (const [index, client] of ["e", "f"].entries()) split.participants.push({ id: randomUUID(), room_id: ids.room,
    client_id_hash: client.repeat(64), nickname: "손님" + index });
  count(room.roomId, 3);
  count(ids.room, 4);

  // Post 1 was marked for deletion, but the server stopped before its comments and reactions were removed.
  Object.assign(split.board_entries.find(item => item.id === "POST#1"), { deleting: true, deletingCategory: "질문" });
  const sequence = split.board_entries.find(item => item.id === "SYSTEM#SEQUENCE");
  ids.post = ++sequence.next;
  const author = "c".repeat(64);
  const entry = { id: "POST#" + ids.post, entry_id: ids.post, kind: "post", parent: null, category: split.board_entries.find(item => item.id === "POST#1").category,
    title: "새 글", body: "본문", author, cat: 1, created: later, replies: 1, hasPhoto: true, reaction_heart: 0 };
  ids.comment = ++sequence.next;
  split.board_entries.push(entry, { id: "COMMENT#" + ids.comment, entry_id: ids.comment, kind: "comment", parent: ids.post, category: null,
    title: null, body: "댓글", author, cat: 1, created: later },
  { id: "REACTION#" + ids.post + "#" + author, emojis: [], version: 2 },
  { id: "RATE#" + author, recent: [later, later], version: 2, ttlExpiresAt: Math.ceil((later + 60000) / 1000) });
  split.board_photos.push({ id: String(ids.post), photo: "data:image/jpeg;base64,bmV3" });

  split.game_scores.push({ game: "darts", owner: "account:newcomer", name: "NewComer", member: true, score: 180, createdAt: later });
  split.game_plays.find(item => item.mode === "duel").plays += 2;
  split.game_plays.push({ day: "2027-01-11", mode_game: "solo#word", mode: "solo", game: "word", plays: 1 });
  split.admin_events.push({ id: ids.event, created_at: later, actor: "server CLI", action: "revoke", target: "FixtureB" });
  return ids;
}
