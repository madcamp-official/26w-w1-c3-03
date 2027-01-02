import assert from "node:assert/strict";
import { test } from "node:test";
import { GetCommand, TransactGetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { createSplitAccounts } from "../db/dynamodb/split-accounts.mjs";

test("split signup writes account and activity atomically with a normalized key", async () => {
  const calls = [];
  const client = { async send(command) { calls.push(command); return {}; } };
  const accounts = createSplitAccounts(client, { accountsTable: "accounts", activityTable: "activity" });
  const salt = Buffer.alloc(16, 1);
  const hash = Buffer.alloc(32, 2);
  assert.deepEqual(await accounts.signup("UserName", salt, hash, 123), { changes: 1 });
  assert.ok(calls[0] instanceof TransactWriteCommand);
  const [profile, activity] = calls[0].input.TransactItems.map(item => item.Put);
  assert.equal(profile.Item.username, "username");
  assert.equal(profile.Item.displayUsername, "UserName");
  assert.equal(profile.Item.password_hash, hash);
  assert.equal(activity.Item.username, "username");
  assert.equal(activity.Item.registered_at, 123);
  assert.ok([profile, activity].every(item => item.ConditionExpression === "attribute_not_exists(username)"));
});

test("split signup distinguishes duplicate username from other transaction failures", async () => {
  const cancelled = Object.assign(new Error("cancelled"), { name: "TransactionCanceledException",
    CancellationReasons: [{ Code: "ConditionalCheckFailed" }] });
  let exists = true;
  const client = { async send(command) {
    if (command instanceof GetCommand) return { Item: exists ? {
      username: "name", displayUsername: "Name", salt: Buffer.alloc(16), password_hash: Buffer.alloc(32),
    } : undefined };
    throw cancelled;
  } };
  const accounts = createSplitAccounts(client, { accountsTable: "accounts", activityTable: "activity" });
  assert.deepEqual(await accounts.signup("Name", Buffer.alloc(16), Buffer.alloc(32)), { changes: 0 });
  exists = false;
  await assert.rejects(accounts.signup("Name", Buffer.alloc(16), Buffer.alloc(32)), cancelled);
});

test("split sessions reject expired or revoked tokens", async () => {
  let version = 1;
  const hash = "a".repeat(64);
  const client = { async send(command) {
    const token = { Item: { username: "name", expires_at: 200, authVersion: 1 } };
    if (command instanceof GetCommand && command.input.TableName === "sessions") return token;
    if (command instanceof TransactGetCommand) return { Responses: [
      token, { Item: { displayUsername: "Name", authVersion: version } }, {},
    ] };
    throw new Error("Unexpected table");
  } };
  const accounts = createSplitAccounts(client, {
    accountsTable: "accounts", activityTable: "activity", sessionsTable: "sessions", administratorsTable: "admins",
  });
  assert.equal((await accounts.session(hash, 100)).username, "Name");
  assert.equal(await accounts.session(hash, 200), null);
  version = 2;
  assert.equal(await accounts.session(hash, 100), null);
});

test("split login records a session and activity in one guarded transaction", async () => {
  const calls = [];
  const client = { async send(command) { calls.push(command); return {}; } };
  const accounts = createSplitAccounts(client, {
    accountsTable: "accounts", activityTable: "activity",
    sessionsTable: "sessions", administratorsTable: "admins",
  });
  const password = Buffer.alloc(32, 2);
  assert.equal(await accounts.login({ username: "Name", authVersion: 2, passwordVersion: 3 },
    password, "a".repeat(64), 200, undefined, 100), true);
  const items = calls[0].input.TransactItems;
  assert.equal(items.length, 3);
  assert.equal(items[0].Update.Key.username, "name");
  assert.equal(items[0].Update.ExpressionAttributeValues[":version"], 2);
  assert.equal(items[1].Update.ExpressionAttributeValues[":now"], 100);
  assert.equal(items[2].Put.Item.authVersion, 2);
  assert.equal(items[2].Put.Item.expires_at, 200);
});
