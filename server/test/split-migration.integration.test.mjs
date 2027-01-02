import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { applySplitMigration, createSplitMigrationTarget, readSplitPlan, verifySplitMigration } from "../db/dynamodb/migrate-to-split.mjs";
import { createSplitAccounts } from "../db/dynamodb/split-accounts.mjs";
import { parallel } from "../db/dynamodb/model.mjs";
import { splitDevelopmentTables as tables, sqliteTables } from "../db/dynamodb/sqlite-table-schema.mjs";
import { privateChat, splitMigrationFixture } from "./split-migration-fixture.mjs";

test("live single-to-split migration resumes, verifies all tables and preserves login without chat text", {
  skip: process.env.SPLIT_MIGRATION_INTEGRATION !== "1", timeout: 240000,
}, async () => {
  const raw = new DynamoDBClient({ profile: "flowcat", region: "ap-southeast-2" });
  const doc = DynamoDBDocumentClient.from(raw, { marshallOptions: { removeUndefinedValues: true } });
  const namespace = "TEST#" + randomUUID() + "#";
  const source = "flowcat-chat-dev";
  const fixture = splitMigrationFixture();
  const reverse = new Map(Object.entries(tables).map(([name, table]) => [table, sqliteTables[name]]));
  const keys = new Map();
  const remember = (TableName, Key) => keys.set(JSON.stringify([TableName, Key]), { TableName, Key });
  let writesLeft = 8, interrupt = true;
  const client = { async send(command) {
    const { TableName, Item, Key } = command.input;
    if (TableName !== source) {
      assert.ok(!JSON.stringify(command.input).includes(privateChat), "must never send legacy chat text to a split table");
      if (command instanceof PutCommand) {
        if (interrupt && --writesLeft === 0) throw new Error("interrupted test write");
        const fields = reverse.get(TableName);
        assert.ok(Item[fields[0]].startsWith(namespace));
        remember(TableName, Object.fromEntries(fields.map(field => [field, Item[field]])));
      }
      if (Key) assert.ok(Key[reverse.get(TableName)[0]].startsWith(namespace));
    }
    return doc.send(command);
  } };
  try {
    await parallel(fixture.rows, async row => {
      const Item = { ...row, PK: namespace + row.PK };
      remember(source, { PK: Item.PK, SK: Item.SK });
      await doc.send(new PutCommand({ TableName: source, Item, ConditionExpression: "attribute_not_exists(PK)" }));
    });
    const read = () => readSplitPlan(client, source, fixture.now, { namespace });
    const plan = await read();
    const target = createSplitMigrationTarget(client, { namespace });
    assert.equal(plan.omittedMessageRows, 2);
    await assert.rejects(applySplitMigration(target, plan, { reread: read }), /interrupted test write/);
    assert.equal((await target.get("rooms", { id: "SYSTEM#SPLIT_MIGRATION" })).status, "IN_PROGRESS");
    interrupt = false;
    await assert.rejects(applySplitMigration(target, plan, { reread: async () => ({ digest: "changed" }) }),
      /Source changed during migration/);
    assert.equal((await target.get("rooms", { id: "SYSTEM#SPLIT_MIGRATION" })).status, "IN_PROGRESS");
    assert.equal((await applySplitMigration(target, plan, { reread: read })).written, 0);
    const verified = await verifySplitMigration(target, plan);
    assert.deepEqual(Object.fromEntries(Object.entries(verified).map(([table, counts]) => [table, counts.matched])), plan.targetCounts);
    assert.deepEqual(await applySplitMigration(target, plan, { reread: read }), { written: 0, seen: verified });
    const room = await target.get("rooms", { id: fixture.room.roomId });
    assert.equal(room.message_count, 2);

    const scopeGet = ({ TableName, Key, ...other }) => {
      const partition = reverse.get(TableName)[0];
      return { TableName, Key: { ...Key, [partition]: namespace + Key[partition] }, ...other };
    };
    const accounts = createSplitAccounts({ send(command) {
      const input = command.input.Key ? scopeGet(command.input) :
        { TransactItems: command.input.TransactItems.map(item => ({ Get: scopeGet(item.Get) })) };
      return client.send(new command.constructor(input));
    } }, { accountsTable: tables.accounts, activityTable: tables.account_activity,
      administratorsTable: tables.administrators, sessionsTable: tables.sessions });
    assert.equal((await accounts.find("fixturea")).password_hash.equals(fixture.passwordHash), true);
    const saved = await accounts.session(fixture.hash, Date.now());
    assert.deepEqual([saved.username, saved.authVersion, saved.is_admin], ["FixtureA", 3, 1]);

    const extra = { TableName: tables.rooms, Item: { id: namespace + "unexpected-room" },
      ConditionExpression: "attribute_not_exists(id)" };
    await client.send(new PutCommand(extra));
    await assert.rejects(verifySplitMigration(target, plan), /Unexpected or different destination item in rooms/);
    const legacy = fixture.rows.find(row => row.entityType === "MESSAGE");
    const { Item } = await doc.send(new GetCommand({ TableName: source, Key: { PK: namespace + legacy.PK, SK: legacy.SK } }));
    assert.equal(Item.text, privateChat);
  } finally {
    try {
      await parallel([...keys.values()], key => doc.send(new DeleteCommand(key)));
    } finally { raw.destroy(); }
  }
});
