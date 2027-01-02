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

test("split album retries an encounter after a concurrent version conflict", async () => {
  let attempts = 0;
  const client = { async send(command) {
    if (command instanceof GetCommand) return {};
    if (command instanceof QueryCommand) return { Items: [] };
    if (command instanceof TransactWriteCommand && ++attempts === 1) {
      const error = new Error("conflict");
      error.name = "TransactionCanceledException";
      error.CancellationReasons = [{ Code: "TransactionConflict" }];
      throw error;
    }
    return {};
  } };
  const album = createSplitAlbum(client, { albumsTable: "album", encountersTable: "encounters",
    accountsTable: "accounts", sessionsTable: "sessions", size: 2 });
  assert.deepEqual(await album.meet("Name", 0, undefined,
    { username: "Name", tokenHash: "b".repeat(64), authVersion: 1 }, 100), [null, null]);
  assert.equal(attempts, 2);
});

test("split album markRead guards the session and compares the album version", async () => {
  let transaction;
  const client = { async send(command) {
    if (command instanceof GetCommand) return { Item: { version: 2, unread: 1 } };
    if (command instanceof QueryCommand) return { Items: [] };
    if (command instanceof TransactWriteCommand) { transaction = command.input.TransactItems; return {}; }
    throw new Error("Unexpected operation");
  } };
  const album = createSplitAlbum(client, { albumsTable: "album", encountersTable: "encounters",
    accountsTable: "accounts", sessionsTable: "sessions", size: 2 });
  await album.markRead("Name", 0, { username: "Name", tokenHash: "c".repeat(64), authVersion: 1 });
  assert.equal(transaction.length, 3);
  assert.equal(transaction[2].Update.ExpressionAttributeValues[":old"], 2);
  assert.equal(transaction[2].Update.ExpressionAttributeValues[":next"], 3);
});

test("guest merge keeps existing unread state and writes marker atomically", async () => {
  let transaction;
  const client = { async send(command) {
    if (command instanceof GetCommand) return command.input.TableName === "imports" ? {} : { Item: {
      username: "name", cat: 0, first_met: 50, encounters: 3, unread: 0, version: 2,
    } };
    if (command instanceof QueryCommand) return { Items: [] };
    if (command instanceof TransactWriteCommand) { transaction = command.input.TransactItems; return {}; }
    throw new Error("Unexpected operation");
  } };
  const album = createSplitAlbum(client, { albumsTable: "album", encountersTable: "encounters",
    accountsTable: "accounts", sessionsTable: "sessions", importsTable: "imports", size: 2 });
  await album.mergeGuest("Name", [{ first: 20, count: 2, unread: true }, null],
    { username: "Name", tokenHash: "c".repeat(64), authVersion: 1 });
  assert.equal(transaction.length, 4);
  assert.equal(transaction[2].Put.TableName, "imports");
  assert.equal(transaction[3].Put.Item.first_met, 20);
  assert.equal(transaction[3].Put.Item.encounters, 5);
  assert.equal(transaction[3].Put.Item.unread, 0);
  assert.equal(transaction[3].Put.ExpressionAttributeValues[":old"], 2);
});

test("split album uses the HTTP repository contract to reject malformed requests", async () => {
  const album = createSplitAlbum({ send() { assert.fail("invalid request accessed storage"); } }, {
    albumsTable: "album", encountersTable: "encounters", accountsTable: "accounts",
    sessionsTable: "sessions", importsTable: "imports", size: 2,
  });
  assert.equal(await album.syncAlbum("Name", { action: "meet", cat: 0, requestId: ["a".repeat(32)] }), null);
  assert.equal(await album.syncAlbum("Name", { action: "load", guest: [undefined, null] }), null);
  assert.equal(await album.syncAlbum("Name", { action: "other", cat: 0 }), null);
});
