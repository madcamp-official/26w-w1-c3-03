import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf, shard } from "../db/dynamodb/model.mjs";
import { planSplitMigration } from "../db/dynamodb/split-migration-plan.mjs";
import { checkSingleTableIdle, planSplitRollback } from "../db/dynamodb/split-rollback-plan.mjs";
import { privateChat, rules, splitMigrationFixture } from "./split-migration-fixture.mjs";
import { changeSplitItems } from "./split-rollback-fixture.mjs";

const source = "flowcat-chat-dev";
function migrated() {
  const fixture = splitMigrationFixture();
  const plan = planSplitMigration(fixture.rows, { source, now: fixture.now, ...rules });
  const split = Object.fromEntries(Object.entries(plan.tables).map(([table, items]) => [table, [...items.values()].map(item => structuredClone(item))]));
  return { ...fixture, split, rows: fixture.rows.map(({ text, ...row }) => row) };
}
const back = (split, rows, now) => planSplitRollback(split, rows, { source, now, ...rules });
function applied(rows, { puts, deletes }) {
  const items = new Map(rows.map(row => [row.PK + "\0" + row.SK, row]));
  for (const item of puts) items.set(item.PK + "\0" + item.SK, item);
  for (const key of deletes) assert.ok(items.delete(key.PK + "\0" + key.SK));
  return [...items.values()];
}

test("rolling back unchanged split tables keeps every account, message row and relationship", () => {
  const { split, rows, now } = migrated();
  const plan = back(split, rows, now);
  assert.equal(plan.keptMessageRows, 2);
  assert.ok(Object.values(plan.changes).every(change => change.added === 0), JSON.stringify(plan.changes));
  const again = back(split, applied(rows, plan), now);
  assert.deepEqual([again.puts.length, again.deletes.length, again.digest], [0, 0, plan.digest]);
});

test("rollback keeps data created, changed and deleted after the cutover without touching chat rows", () => {
  const { split, rows, now, room, hash } = migrated();
  const later = now + 60000;
  const ids = changeSplitItems(split, { now, later, hash, room });
  const plan = back(split, rows, later);
  const result = applied(rows, plan);
  const get = (PK, SK) => result.find(row => row.PK === PK && row.SK === SK);
  assert.ok(!JSON.stringify(plan).includes(privateChat));
  assert.ok([...plan.puts, ...plan.deletes].every(item => !item.SK.startsWith("MESSAGE#")));
  assert.equal(result.filter(row => row.entityType === "MESSAGE").length, 2);

  // A new member with a session, and a logout of the migrated session.
  assert.equal(get("ACCOUNT#newcomer", "PROFILE").username, "NewComer");
  assert.equal(get("MEMBERS#" + shard("newcomer"), "ACCOUNT#newcomer").lastLoginAt, later);
  assert.equal(get("SESSION#" + ids.session, "META").accountKey, "ACCOUNT#newcomer");
  assert.equal(get("ACCOUNT#newcomer", "SESSION#" + ids.session).entityType, "SESSION_REF");
  assert.equal(get("SESSION#" + hash, "META"), undefined);
  assert.equal(get("ACCOUNT#fixturea", "SESSION#" + hash), undefined);
  // Counts add to the old rows, and an unfinished room is closed as interrupted.
  assert.equal(get("ROOM#" + room.roomId, "META").messageCount, 3);
  assert.deepEqual([get("ROOM#" + ids.room, "META").status, get("ROOM#" + ids.room, "META").messageCount], ["INTERRUPTED", 4]);
  const messages = result.filter(row => row.entityType === "METRIC").reduce((sum, row) => sum + (row.messages ?? 0), 0);
  assert.equal(messages, split.rooms.filter(row => row.id.startsWith("METRIC#")).reduce((sum, row) => sum + row.message_count, 0));
  assert.ok(get("METRIC#" + dayOf(later) + "#" + shard("e".repeat(64)), "VISITOR#" + "e".repeat(64)));
  // The new post is indexed, and the half-finished deletion is completed.
  assert.ok(get("BOARD#FEED#ALL", "ENTRY#" + String(ids.post).padStart(16, "0")));
  assert.equal(get("BOARD#POST#" + ids.post, "PHOTO").photo, "data:image/jpeg;base64,bmV3");
  assert.ok(!result.some(row => row.PK === "BOARD#POST#1"));
  assert.ok(!result.some(row => row.PK.startsWith("BOARD#FEED#") && row.id === 1));
  assert.equal(get("RANKING#darts", "SCORE#account:newcomer").score, 180);
  assert.deepEqual([get("PLAYS#2027-01-10", "duel#yacht").plays, get("PLAYS#2027-01-10", "solo#yacht").plays, get("PLAYS#2027-01-11", "solo#word").plays], [5, 5, 1]);
  assert.ok(result.some(row => row.SK === "EVENT#" + String(later).padStart(16, "0") + "#" + ids.event));
  assert.deepEqual([back(split, result, later).puts.length, back(split, result, later).deletes.length], [0, 0]);
});

test("rollback stops instead of losing data it cannot represent", () => {
  const { split, rows, now } = migrated();
  const changed = (table, change) => () => back({ ...split, [table]: change(structuredClone(split[table])) }, rows, now);
  assert.throws(changed("accounts", items => items.map(item => ({ ...item, future: 1 }))), /not preserve accounts/);
  assert.throws(changed("game_scores", items => items.map(item => ({ ...item, future: 1 }))), /not preserve game_scores/);
  assert.throws(changed("board_reactions", items => items.slice(1)), /not preserve board_reactions/);
  assert.throws(changed("rooms", items => items.map(item => item.id.startsWith("METRIC#") ? item : { ...item, message_count: 0 })), /room message count/);
  assert.throws(changed("accounts", () => []), /account relationship/);
  assert.throws(changed("board_entries", items => [...items, { id: "FUTURE#1" }]), /board entry/);
  assert.throws(() => back(split, [...rows, { PK: "X", SK: "Y", entityType: "FUTURE" }], now), /entity type/);
});

test("rollback refuses to overwrite a single table that received new data after the cutover", () => {
  const { rows, now } = migrated();
  checkSingleTableIdle(rows, now);
  assert.throws(() => checkSingleTableIdle([...rows, { entityType: "ROOM", startedAt: now + 1, endedAt: null }], now), /newer ROOM/);
  assert.throws(() => checkSingleTableIdle([...rows, { entityType: "ACCOUNT", lastLoginAt: now + 1 }], now), /newer ACCOUNT/);
});
