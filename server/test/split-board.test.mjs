import assert from "node:assert/strict";
import { test } from "node:test";
import { GetCommand, ScanCommand, TransactGetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { createSplitBoard } from "../db/dynamodb/split-board.mjs";

test("board creation reserves sequence and author rate in the same transaction", async () => {
  let writes;
  const client = { async send(command) {
    if (command instanceof GetCommand) return {};
    if (command instanceof TransactWriteCommand) { writes = command.input.TransactItems; return {}; }
    throw new Error("Unexpected command");
  } };
  const board = createSplitBoard(client, { entriesTable: "board" });
  const result = await board.create({ parent: null, author: "a", created: 100, title: "test" });
  assert.deepEqual(result, { id: 1 });
  assert.equal(writes.length, 3);
  assert.equal(writes[2].Put.Item.id, "POST#1");
  assert.equal(writes[2].Put.Item.entry_id, 1);
});

test("board listing scans every page and orders only posts", async () => {
  const client = { async send(command) {
    if (command instanceof GetCommand) return { Item: { id: "POST#1" } };
    if (!(command instanceof ScanCommand)) throw new Error("Unexpected command");
    if (command.input.ExpressionAttributeValues[":comment"]) {
      return { Items: [{ id: "COMMENT#3", entry_id: 3, kind: "comment", parent: 1 }] };
    }
    return command.input.ExclusiveStartKey
      ? { Items: [{ id: "POST#2", entry_id: 2, kind: "post", category: "질문" }] }
      : { Items: [{ id: "POST#1", entry_id: 1, kind: "post", category: "질문" }],
        LastEvaluatedKey: { id: "next" } };
  } };
  const board = createSplitBoard(client, { entriesTable: "board" });
  assert.deepEqual((await board.list("질문", 10)).map(item => item.id), [2, 1]);
  assert.deepEqual((await board.comments(1)).map(item => item.id), [3]);
});

test("board reaction changes ownership and aggregate in one transaction", async () => {
  let writes;
  const client = { async send(command) {
    if (command instanceof TransactGetCommand) return { Responses: [
      { Item: { id: "POST#1", entry_id: 1, kind: "post" } }, {},
    ] };
    if (command instanceof TransactWriteCommand) { writes = command.input.TransactItems; return {}; }
    throw new Error("Unexpected command");
  } };
  const board = createSplitBoard(client, { entriesTable: "board", reactionsTable: "reactions" });
  const result = await board.react({ post: 1, entry: 1, author: "hash", emoji: "heart", on: true, limit: 3 });
  assert.equal(result.reactions.heart, 1);
  assert.equal(writes.length, 3);
  assert.equal(writes[1].Update.ExpressionAttributeNames["#count"], "reaction_heart");
  assert.equal(writes[2].Put.Item.author_emoji, "hash#heart");
});

test("board photo is stored separately from the post in the same transaction", async () => {
  let writes;
  const client = { async send(command) {
    if (command instanceof GetCommand) return {};
    if (command instanceof TransactWriteCommand) { writes = command.input.TransactItems; return {}; }
    throw new Error("Unexpected command");
  } };
  const board = createSplitBoard(client, { entriesTable: "board", photosTable: "photos" });
  await board.create({ parent: null, author: "a", created: 100, title: "test", photo: "image-data" });
  assert.equal(writes[2].Put.Item.hasPhoto, true);
  assert.equal(writes[2].Put.Item.photo, undefined);
  assert.equal(writes[3].Put.TableName, "photos");
  assert.equal(writes[3].Put.Item.photo, "image-data");
});

test("board edits reject other authors and save the photo with the post", async () => {
  let writes;
  const client = { async send(command) {
    if (command instanceof GetCommand) return { Item: {
      id: "POST#1", entry_id: 1, kind: "post", author: "owner", category: "질문",
    } };
    if (command instanceof TransactWriteCommand) { writes = command.input.TransactItems; return {}; }
    throw new Error("Unexpected command");
  } };
  const board = createSplitBoard(client, { entriesTable: "board", photosTable: "photos" });
  assert.deepEqual(await board.edit({ id: 1, owner: "other", body: "new" }), { status: 403 });
  assert.equal(writes, undefined);
  assert.deepEqual(await board.edit({ id: 1, owner: "owner", title: "new", body: "body",
    category: "잡담", photo: "image" }), { category: "질문" });
  assert.equal(writes.length, 2);
  assert.equal(writes[0].Update.ExpressionAttributeValues[":owner"], "owner");
  assert.equal(writes[1].Put.Item.photo, "image");
});

test("comment edit checks that its post still exists in the same transaction", async () => {
  let writes;
  const client = { async send(command) {
    if (command instanceof GetCommand) return { Item: command.input.Key.id === "POST#1"
      ? { id: "POST#1", kind: "post", category: "질문" }
      : { id: "COMMENT#2", kind: "comment", parent: 1, author: "owner" } };
    if (command instanceof TransactWriteCommand) { writes = command.input.TransactItems; return {}; }
    throw new Error("Unexpected command");
  } };
  const board = createSplitBoard(client, { entriesTable: "board" });
  await board.edit({ id: 1, commentId: 2, owner: "owner", body: "new" });
  assert.equal(writes[0].Update.Key.id, "COMMENT#2");
  assert.equal(writes[1].ConditionCheck.Key.id, "POST#1");
  assert.match(writes[1].ConditionCheck.ConditionExpression, /attribute_exists\(id\)/);
});

test("comment edit returns 404 when the post is deleted during the transaction", async () => {
  let deleted = false;
  const client = { async send(command) {
    if (command instanceof GetCommand) {
      if (command.input.Key.id === "POST#1") return deleted ? {} : { Item: { id: "POST#1", kind: "post" } };
      return { Item: { id: "COMMENT#2", parent: 1, author: "owner" } };
    }
    if (command instanceof TransactWriteCommand) {
      deleted = true;
      throw Object.assign(new Error("condition failed"), { name: "TransactionCanceledException",
        CancellationReasons: [{ Code: "None" }, { Code: "ConditionalCheckFailed" }] });
    }
    throw new Error("Unexpected command");
  } };
  const board = createSplitBoard(client, { entriesTable: "board" });
  assert.deepEqual(await board.edit({ id: 1, commentId: 2, owner: "owner", body: "new" }), { status: 404 });
});

test("large post cleanup follows scan cursors and removes dependencies before chunked comment deletes", async () => {
  const comments = Array.from({ length: 101 }, (_, i) => i + 2);
  const deleted = [];
  const client = { async send(cmd) {
    if (cmd instanceof GetCommand) return { Item: { id: "POST#1", author: "owner", category: "질문",
      deleting: true, deletingCategory: "질문" } };
    if (cmd instanceof ScanCommand) {
      const { ProjectionExpression: fields, ExclusiveStartKey: cursor } = cmd.input;
      if (fields === "entry_id") return cursor
        ? { Items: comments.map(entry_id => ({ entry_id })) }
        : { Items: [], LastEvaluatedKey: { id: "unrelated" } };
      if (cmd.input.TableName === "reactions") return { Items: [{ entry: "102", author_emoji: "me#heart" }] };
      return { Items: [...comments, 999].map(id => ({ id: "REACTION#" + id + "#me" })) };
    }
    assert.ok(cmd instanceof TransactWriteCommand);
    assert.ok(cmd.input.TransactItems.length <= 100);
    deleted.push(...cmd.input.TransactItems.map(({ Delete }) => [Delete.TableName, Delete.Key]));
    return {};
  } };
  const board = createSplitBoard(client, { entriesTable: "board", reactionsTable: "reactions",
    photosTable: "photos", replyTargetsTable: "links" });
  assert.deepEqual(await board.change({ id: 1, owner: "owner", action: "delete" }), { category: "질문" });
  assert.deepEqual(deleted.slice(0, 102), [
    ["reactions", { entry: "102", author_emoji: "me#heart" }],
    ...comments.map(id => ["board", { id: "REACTION#" + id + "#me" }]),
  ]);
  assert.deepEqual(deleted.slice(102), [
    ...comments.flatMap(id => [["links", { id: String(id) }], ["board", { id: "COMMENT#" + id }]]),
    ["photos", { id: "1" }], ["board", { id: "POST#1" }],
  ]);
});

test("an administrator's delete commits the mark, the audit record and the permission checks once", async () => {
  const tables = { entriesTable: "board", reactionsTable: "reactions", photosTable: "photos", replyTargetsTable: "links",
    accountsTable: "accounts", administratorsTable: "admins", sessionsTable: "sessions", adminEventsTable: "events" };
  const item = { id: "POST#1", author: "writer", category: "질문" };
  const transactions = [];
  let interrupted = true;
  const client = { async send(cmd) {
    if (cmd instanceof GetCommand) return { Item: item };
    if (cmd instanceof ScanCommand) {
      if (interrupted) throw new Error("interrupted cleanup");
      return { Items: [] };
    }
    transactions.push(cmd.input.TransactItems);
    if (transactions.length === 1) Object.assign(item, { deleting: true, deletingCategory: "질문" });
    return {};
  } };
  const board = createSplitBoard(client, tables);
  const admin = { username: "Operator", authVersion: 4, tokenHash: "hash" };
  const request = { id: 1, owner: "operator", action: "delete", admin };
  assert.deepEqual(await board.change({ ...request, admin: undefined }), { status: 403 });
  assert.deepEqual(await board.change({ ...request, action: "edit", body: "new" }), { status: 403 });
  assert.equal(transactions.length, 0);

  await assert.rejects(board.change(request), /interrupted cleanup/);
  const [mark, event, ...checks] = transactions[0];
  assert.equal(mark.Update.ExpressionAttributeValues[":owner"], "writer");
  const { id, created_at, ...record } = event.Put.Item;
  assert.ok(id && created_at);
  assert.deepEqual(record, { actor: "Operator", action: "delete_post", target: "글 1" });
  assert.deepEqual(checks.map(({ ConditionCheck: { TableName, Key } }) => [TableName, Key]), [
    ["accounts", { username: "operator" }], ["admins", { username: "operator" }], ["sessions", { token_hash: "hash" }]]);

  interrupted = false;
  assert.deepEqual(await board.change(request), { category: "질문" });
  assert.ok(transactions.slice(1).flat().every(operation => operation.Delete));
});
