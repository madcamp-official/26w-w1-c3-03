import assert from "node:assert/strict";
import { test } from "node:test";
import { GetCommand, ScanCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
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
    if (!(command instanceof ScanCommand)) throw new Error("Unexpected command");
    return command.input.ExclusiveStartKey
      ? { Items: [{ id: "POST#2", entry_id: 2, kind: "post", category: "질문" }] }
      : { Items: [{ id: "POST#1", entry_id: 1, kind: "post", category: "질문" },
          { id: "COMMENT#3", entry_id: 3, kind: "comment", parent: 1 }],
        LastEvaluatedKey: { id: "next" } };
  } };
  const board = createSplitBoard(client, { entriesTable: "board" });
  assert.deepEqual((await board.list("질문", 10)).map(item => item.id), [2, 1]);
  assert.deepEqual((await board.comments(1)).map(item => item.id), [3]);
});

test("board reaction changes ownership and aggregate in one transaction", async () => {
  let writes;
  const client = { async send(command) {
    if (command instanceof GetCommand) return command.input.Key.id === "POST#1"
      ? { Item: { id: "POST#1", entry_id: 1, kind: "post" } } : {};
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
