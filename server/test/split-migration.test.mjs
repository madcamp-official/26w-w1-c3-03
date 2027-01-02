import assert from "node:assert/strict";
import { test } from "node:test";
import { readSplitPlan } from "../db/dynamodb/migrate-to-split.mjs";
import { planSplitMigration } from "../db/dynamodb/split-migration-plan.mjs";
import { rules, splitMigrationFixture, privateChat } from "./split-migration-fixture.mjs";

test("the split plan preserves all 21 tables, credentials, board links, and counts with neither chat payload nor message rows", async () => {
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
  assert.equal(Object.keys(plan.tables).length, 21);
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
  assert.equal(get("album_error_details", "SLOT#0001").status, 503);
  for (const table of Object.values(plan.tables)) for (const item of table.values()) {
    assert.ok(!JSON.stringify(item).includes(privateChat));
    assert.ok(!("text" in item));
  }
  assert.equal(plan.digest, planSplitMigration([...rows].reverse(), { source: "flowcat-chat-dev", now, ...rules }).digest);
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
