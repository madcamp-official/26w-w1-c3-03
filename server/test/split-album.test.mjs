import assert from "node:assert/strict";
import { test } from "node:test";
import { GetCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { createSplitAlbum } from "../db/dynamodb/split-album.mjs";

test("split album writes encounter and authenticated album update atomically", async () => {
  const calls = [];
  const client = { async send(command) {
    calls.push(command);
    if (command instanceof GetCommand) return {};
    if (command instanceof QueryCommand) return { Items: [
      { username: "name", cat: 0, first_met: 100, encounters: 1, unread: 1 },
    ] };
    if (command instanceof TransactWriteCommand) return {};
    throw new Error("Unexpected operation");
  } };
  const album = createSplitAlbum(client, { albumsTable: "album", encountersTable: "encounters",
    accountsTable: "accounts", sessionsTable: "sessions", size: 2 });
  const result = await album.meet("Name", 0, "a".repeat(32),
    { username: "Name", tokenHash: "b".repeat(64), authVersion: 3 }, 100);
  assert.deepEqual(result, [{ first: 100, count: 1, unread: true }, null]);
  const transaction = calls.find(command => command instanceof TransactWriteCommand).input.TransactItems;
  assert.equal(transaction.length, 4);
  assert.equal(transaction[0].ConditionCheck.ExpressionAttributeValues[":version"], 3);
  assert.equal(transaction[1].ConditionCheck.Key.token_hash, "b".repeat(64));
  assert.equal(transaction[2].Put.Item.encounters, 1);
  assert.equal(transaction[3].Put.Item.request_id, "a".repeat(32));
});
