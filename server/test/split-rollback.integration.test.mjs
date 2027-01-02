import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { applySplitMigration, createSplitMigrationTarget, readSplitPlan, scan } from "../db/dynamodb/migrate-to-split.mjs";
import { parallel } from "../db/dynamodb/model.mjs";
import { createSplitRollback } from "../db/dynamodb/rollback-to-single.mjs";
import { keyId, keyOf } from "../db/dynamodb/split-migration-plan.mjs";
import { splitDevelopmentTables as tables, sqliteTables } from "../db/dynamodb/sqlite-table-schema.mjs";
import { createDynamoStore } from "../db/dynamodb/store.mjs";
import { privateChat, splitMigrationFixture } from "./split-migration-fixture.mjs";
import { changeSplitItems } from "./split-rollback-fixture.mjs";

test("live rollback resumes after a failure and the previous driver serves data created after the cutover", {
  skip: process.env.SPLIT_ROLLBACK_INTEGRATION !== "1", timeout: 240000,
}, async () => {
  const open = () => new DynamoDBClient({ profile: "flowcat", region: "ap-southeast-2" });
  const raw = open(), doc = DynamoDBDocumentClient.from(raw, { marshallOptions: { removeUndefinedValues: true } });
  const namespace = "TEST#" + randomUUID() + "#", source = "flowcat-chat-dev";
  const fixture = splitMigrationFixture();
  let store, writesLeft = Infinity;
  const client = { async send(command) {
    const { TableName, Item, Key } = command.input;
    if (!(command instanceof ScanCommand)) {
      const partition = TableName === source ? "PK" : sqliteTables[Object.keys(tables).find(name => tables[name] === TableName)][0];
      assert.ok((Item ?? Key)[partition].startsWith(namespace), "write outside the test namespace");
    }
    if (TableName === source && !(command instanceof ScanCommand) && --writesLeft < 0) throw new Error("interrupted test write");
    const result = await doc.send(command);
    assert.ok(!JSON.stringify(result.Items ?? []).includes(privateChat), "must not read old chat text");
    return result;
  } };
  try {
    await parallel(fixture.rows, row => doc.send(new PutCommand({ TableName: source, Item: { ...row, PK: namespace + row.PK } })), 20);
    const read = () => readSplitPlan(client, source, fixture.now, { namespace });
    const plan = await read(), target = createSplitMigrationTarget(client, { namespace });
    const later = fixture.now + 60000;
    const rollback = createSplitRollback(client, { source, now: later, namespace });
    await assert.rejects(rollback.plan(), /not in the expected state/);
    await applySplitMigration(target, plan, { reread: read });

    // The split server runs for a while: save its changes to the live tables.
    const split = Object.fromEntries(Object.entries(plan.tables).map(([table, items]) => [table, [...items.values()].map(item => structuredClone(item))]));
    const ids = changeSplitItems(split, { now: fixture.now, later, hash: fixture.hash, room: fixture.room });
    const scoped = (table, item) => ({ ...item, [sqliteTables[table][0]]: namespace + item[sqliteTables[table][0]] });
    await parallel(Object.entries(split).flatMap(([table, items]) => items.map(item => [table, item])), ([table, item]) =>
      client.send(new PutCommand({ TableName: tables[table], Item: scoped(table, item) })), 20);
    for (const [table, before] of Object.entries(plan.tables)) {
      const kept = new Set(split[table].map(item => keyId(table, item)));
      for (const [key, item] of before) if (!kept.has(key)) {
        await client.send(new DeleteCommand({ TableName: tables[table], Key: scoped(table, keyOf(table, item)) }));
      }
    }

    const { digest, puts, deletes } = await rollback.plan();
    assert.ok(puts.length > 10 && deletes.length > 0);
    await assert.rejects(rollback.verify(), /not in the expected state: COMPLETE/);
    await assert.rejects(rollback.apply("0".repeat(64)), /digest changed/);
    writesLeft = 5;
    await assert.rejects(rollback.apply(digest), /interrupted test write/);
    writesLeft = Infinity;
    const marker = async () => (await target.get("rooms", { id: "SYSTEM#SPLIT_MIGRATION" })).status;
    assert.equal(await marker(), "ROLLING_BACK"); // the split driver starts only when this is COMPLETE
    assert.equal((await rollback.apply(digest)).digest, digest);
    assert.equal(await marker(), "ROLLED_BACK");
    await rollback.verify();
    await assert.rejects(rollback.apply(digest), /not in the expected state: ROLLED_BACK/);
    await assert.rejects(applySplitMigration(target, plan, { reread: read }), /different source/);

    // Use the result through the previous driver, including writes that depend on stored versions.
    const storeRaw = open();
    store = await createDynamoStore({ tableName: source, region: "ap-southeast-2", namespace, rawClient: storeRaw,
      client: DynamoDBDocumentClient.from(storeRaw, { marshallOptions: { removeUndefinedValues: true } }) });
    const { accounts, board, daily, ranking, gamePlays, syncAlbum, syncAchievements, adminMembers, adminEvents } = store.database;
    const session = await accounts.session(ids.session, Date.now());
    assert.equal(session.username, "NewComer");
    assert.equal(await accounts.session(fixture.hash, Date.now()), null);
    const album = await syncAlbum("NewComer", { action: "meet", cat: 2 }, session);
    assert.equal(album[2].count, 4);
    assert.equal((await syncAchievements("NewComer", { source: "b".repeat(32), clicks: 1, wins: 0, spins: 0 }, session)).clicks, 6);
    assert.ok((await adminMembers(Date.now())).some(member => member.username === "NewComer" && member.sessions === 1));
    assert.ok((await adminEvents()).some(event => event.target === "FixtureB"));
    assert.equal((await ranking.list("darts"))[0].name, "NewComer");
    await gamePlays.count({ day: "2027-01-10", mode: "duel", game: "yacht" });
    assert.deepEqual((await gamePlays.list(["2027-01-10", "2027-01-11"])).map(row => [row.day, row.mode, row.game, row.plays]).sort(),
      [["2027-01-10", "duel", "yacht", 6], ["2027-01-10", "solo", "yacht", 5], ["2027-01-11", "solo", "word", 1]]);
    assert.ok((await daily.plays("2027-01-10")).length);
    assert.equal(await board.post(1), undefined);
    const post = await board.post(ids.post);
    assert.deepEqual([post.title, post.replies, post.photo], ["새 글", 1, "data:image/jpeg;base64,bmV3"]);
    assert.ok((await board.list(null, ids.comment + 1)).some(item => item.id === ids.post));
    const created = await board.create({ parent: ids.post, category: null, title: null, body: "이어서", author: "c".repeat(64), cat: 0, created: Date.now() });
    assert.equal(created.id, ids.comment + 1);
    const reacted = await board.react({ post: ids.post, entry: ids.post, author: "c".repeat(64), emoji: "heart", on: true, limit: 5 });
    assert.deepEqual(reacted, { reactions: { heart: 1 }, mine: ["heart"] });
    const legacy = fixture.rows.find(row => row.entityType === "MESSAGE");
    const { Item } = await doc.send(new GetCommand({ TableName: source, Key: { PK: namespace + legacy.PK, SK: legacy.SK } }));
    assert.equal(Item.text, privateChat);
  } finally {
    try {
      await store?.close();
      // Remove only this run's namespace, including rows that the previous driver added.
      await parallel([[source, ["PK", "SK"]], ...Object.entries(sqliteTables).map(([name, keys]) => [tables[name], keys])], async ([TableName, keys]) => {
        const found = [];
        for await (const item of scan(doc, { TableName, FilterExpression: "begins_with(#p, :n)", ExpressionAttributeNames: { "#p": keys[0] },
          ExpressionAttributeValues: { ":n": namespace } })) found.push(Object.fromEntries(keys.map(key => [key, item[key]])));
        await parallel(found, Key => doc.send(new DeleteCommand({ TableName, Key })));
      });
    } finally { raw.destroy(); }
  }
});
