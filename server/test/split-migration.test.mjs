import assert from "node:assert/strict";
import { test } from "node:test";
import { applySplitMigration, createSplitMigrationTarget, readSplitPlan, verifySplitMigration } from "../db/dynamodb/migrate-to-split.mjs";
import { splitProductionTables, sqliteTables } from "../db/dynamodb/sqlite-table-schema.mjs";
import { planSplitMigration } from "../db/dynamodb/split-migration-plan.mjs";
import { rules, splitMigrationFixture, privateChat } from "./split-migration-fixture.mjs";

test("the split plan preserves all 23 tables, credentials, board links, and counts with neither chat payload nor message rows", async () => {
  const fixture = splitMigrationFixture(), { rows, now } = fixture;
  let scans = 0;
  const client = { async send({ input }) {
    const attributes = input.ProjectionExpression.split(/,\s*/).map(part => input.ExpressionAttributeNames[part] ?? part);
    const isMessageScan = !input.FilterExpression.startsWith("NOT");
    assert.ok(!attributes.includes("text"), "source scan must not request any chat body");
    if (isMessageScan) assert.deepEqual(attributes, ["PK", "SK", "entityType", "participantId", "sentAt"]);
    const firstPage = !input.ExclusiveStartKey;
    const matching = rows.filter(row => (row.entityType === "MESSAGE") === isMessageScan);
    scans++;
    const slice = firstPage ? matching.slice(0, 10) : matching.slice(10);
    return { Items: slice.map(row => Object.fromEntries(attributes.filter(name => name in row).map(name => [name, row[name]]))),
      ...(firstPage && { LastEvaluatedKey: { PK: "test", SK: "cursor" } }) };
  } };
  const plan = await readSplitPlan(client, "flowcat-chat-dev", now);
  assert.equal(scans, 4);
  assert.equal(Object.keys(plan.tables).length, 23);
  assert.equal(plan.omittedMessageRows, 2);
  assert.equal(plan.preservedMessageCount, 2);
  const get = (table, ...key) => plan.tables[table].get(JSON.stringify(key));
  assert.equal(get("rooms", fixture.room.roomId).message_count, 2);
  assert.equal([...plan.tables.rooms.values()].find(row => row.id.startsWith("METRIC#MESSAGES#")).message_count, 2);
  const account = get("accounts", "fixturea");
  assert.deepEqual([account.authVersion, account.passwordVersion, account.sessionSetVersion], [3, 5, 7]);
  assert.deepEqual(Buffer.from(account.password_hash), fixture.passwordHash);
  assert.equal(get("sessions", fixture.hash).authVersion, 3);
  assert.equal(get("board_entries", "POST#1").replies, 3);
  assert.equal(get("board_entries", "POST#1").reaction_heart, 2);
  assert.deepEqual([get("board_entries", "COMMENT#22").replyTo, get("board_reply_targets", "23").reply_to], [2, 3]);
  assert.match(get("board_photos", "1").photo, /^data:image/);
  assert.equal(get("daily_plays", "2027-01-10", "ACCOUNT#fixturea").linkedBrowser, "1".repeat(64));
  assert.equal(get("daily_plays", "2027-01-11", "4".repeat(64)).name, "졸린 냥이");
  const guest = "browser:" + "3".repeat(64) + ":치즈";
  assert.deepEqual([...plan.tables.game_scores.values()].sort((a, b) => a.score - b.score), [
    { game: "darts", owner: guest, name: "치즈", member: false, score: 120, createdAt: now - 80 },
    { game: "yacht", owner: "account:fixturea", name: "FixtureA", member: true, score: 210, createdAt: now - 90 },
  ]);
  assert.deepEqual([...plan.tables.game_plays.values()].map(({ plays, ...row }) => [row, plays]).sort((a, b) => a[1] - b[1]), [
    [{ day: "2027-01-10", mode_game: "duel#yacht", mode: "duel", game: "yacht" }, 3],
    [{ day: "2027-01-10", mode_game: "solo#yacht", mode: "solo", game: "yacht" }, 5],
  ]);
  assert.equal(get("album_error_details", "SLOT#0001").status, 503);
  for (const table of Object.values(plan.tables)) for (const item of table.values()) {
    assert.ok(!JSON.stringify(item).includes(privateChat));
    assert.ok(!("text" in item));
  }
  assert.equal(plan.digest, planSplitMigration([...rows].reverse(), { source: "flowcat-chat-dev", now, ...rules }).digest);
});

test("production data is written only to production split tables and certified after a full comparison", async () => {
  const { rows, now } = splitMigrationFixture();
  const source = "flowcat-chat-prod", plan = planSplitMigration(rows, { source, now, ...rules });
  const logical = new Map(Object.entries(splitProductionTables).map(([name, table]) => [table, name]));
  const items = new Map();
  const client = { async send({ constructor, input }) {
    const name = logical.get(input.TableName);
    assert.ok(name, "unexpected table " + input.TableName);
    const id = key => input.TableName + JSON.stringify(sqliteTables[name].map(field => key[field]));
    if (constructor.name === "PutCommand") {
      if (items.has(id(input.Item))) throw Object.assign(new Error(), { name: "ConditionalCheckFailedException" });
      items.set(id(input.Item), { table: input.TableName, item: structuredClone(input.Item) });
      return {};
    }
    if (constructor.name === "GetCommand") return { Item: items.get(id(input.Key))?.item };
    if (constructor.name === "UpdateCommand") { items.get(id(input.Key)).item.status = input.ExpressionAttributeValues[":complete"]; return {}; }
    return { Items: [...items.values()].filter(row => row.table === input.TableName).map(row => row.item) };
  } };
  const target = createSplitMigrationTarget(client, { source });
  await assert.rejects(verifySplitMigration(target, plan), /Missing destination item/);
  const { written } = await applySplitMigration(target, plan, { reread: async () => plan });
  assert.equal(written, Object.values(plan.targetCounts).reduce((a, b) => a + b, 0));
  await verifySplitMigration(target, plan);
  assert.equal((await target.get("rooms", { id: "SYSTEM#SPLIT_MIGRATION" })).source, source);
  // Another plan must not reuse a destination that is already certified.
  await assert.rejects(applySplitMigration(target, { ...plan, digest: "0".repeat(64) }, { reread: async () => plan }), /different source/);
  assert.throws(() => createSplitMigrationTarget(client, { source, namespace: "TEST#a#" }), /Invalid rehearsal namespace/);
  assert.throws(() => createSplitMigrationTarget(client, { source: "other" }), /Unsupported migration source/);
});

test("plan rejects a game score with an unknown game, a wrong owner, a missing account or an invalid score", () => {
  const { rows, now } = splitMigrationFixture();
  const withScore = (member, changes) => () => planSplitMigration(rows.map(row =>
    row.entityType === "GAME_SCORE" && row.member === member ? { ...row, ...changes } : row), { source: "flowcat-chat-prod", now, ...rules });
  for (const changes of [{ PK: "RANKING#tic" }, { score: 0 }, { score: 1.5 }, { createdAt: null }, { member: 1 }, { name: "" }]) {
    assert.throws(withScore(true, changes), /Invalid source game score/);
  }
  assert.throws(withScore(true, { name: "FixtureB" }), /game score owner/);
  assert.throws(withScore(true, { name: "Nobody", SK: "SCORE#account:nobody" }), /account relationship/);
  assert.throws(withScore(false, { name: "고등어" }), /game score owner/);
  assert.throws(withScore(false, { SK: "SCORE#browser:short:치즈" }), /game score owner/);
});

test("plan rejects a game play with an unknown game or mode, a wrong key or an invalid count", () => {
  const { rows, now } = splitMigrationFixture();
  for (const changes of [{ game: "chess" }, { mode: "team" }, { SK: "solo#darts" }, { PK: "PLAYS#today" }, { plays: 0 }, { plays: 1.5 }]) {
    assert.throws(() => planSplitMigration(rows.map(row => row.entityType === "GAME_PLAY" && row.mode === "solo" ? { ...row, ...changes } : row),
      { source: "flowcat-chat-prod", now, ...rules }), /Invalid source game play/);
  }
});

test("plan rejects an unknown entity, missing room message metadata, or inconsistent derived data", () => {
  const { rows, now } = splitMigrationFixture();
  const make = input => planSplitMigration(input, { source: "flowcat-chat-dev", now, ...rules });
  assert.throws(() => make([...rows, { PK: "test", SK: "unknown", entityType: "FUTURE" }]), /entity type/);
  assert.throws(() => make(rows.filter(row => row.entityType !== "MESSAGE")), /message totals disagree/);
  assert.throws(() => make(rows.map(row => row.entityType === "BOARD_POST" && row.id === 1 ? { ...row, reaction_heart: 9 } : row)),
    /reaction aggregate/);
  assert.throws(() => make(rows.map(row => row.entityType === "METRIC" && row.signups ? { ...row, signups: row.signups + 1 } : row)),
    /daily room, signup or visitor totals disagree/);
  const mixed = rows.map(row => row.entityType === "ROOM" && row.legacyId === 1 ? { ...row, messageCount: 2 } : row);
  assert.equal(make(mixed).messageCountPolicy, "counter-includes-rows");
  assert.equal(make(mixed.filter(row => row.entityType !== "MESSAGE")).preservedMessageCount, 2);
});
