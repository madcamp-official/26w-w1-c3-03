import assert from "node:assert/strict";
import { test } from "node:test";
import { GetCommand, ScanCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { createSplitAdmin } from "../db/dynamodb/split-admin.mjs";

const tables = { accountsTable: "accounts", sessionsTable: "sessions",
  administratorsTable: "administrators", adminEventsTable: "events" };

test("admin revocation counts every session page and guards actor, target and audit in one transaction", async () => {
  let transaction;
  const client = { async send(command) {
    if (command instanceof GetCommand) return command.input.TableName === "accounts"
      ? { Item: { username: "member", displayUsername: "Member", authVersion: 2, sessionSetVersion: 4 } } : {};
    if (command instanceof ScanCommand) return command.input.ExclusiveStartKey
      ? { Count: 2 } : { Count: 1, LastEvaluatedKey: { token_hash: "next" } };
    if (command instanceof TransactWriteCommand) { transaction = command.input.TransactItems; return {}; }
    throw new Error("Unexpected command");
  } };
  const admin = createSplitAdmin(client, tables);
  assert.deepEqual(await admin.updateAdmin("Operator", "revoke", "Member", null, null,
    { tokenHash: "hash", authVersion: 7 }), { removed: 3 });
  assert.equal(transaction.find(item => item.Put?.TableName === "events").Put.Item.target, "Member");
  assert.equal(transaction.find(item => item.Update)?.Update.ExpressionAttributeValues[":set"], 4);
  assert.ok(transaction.some(item => item.ConditionCheck?.TableName === "administrators" &&
    item.ConditionCheck.Key.username === "operator"));
  assert.ok(transaction.some(item => item.ConditionCheck?.TableName === "sessions"));
});

test("admin revocation refuses an administrator target", async () => {
  const client = { async send(command) {
    if (command instanceof GetCommand) return { Item: command.input.TableName === "accounts"
      ? { authVersion: 0, sessionSetVersion: 0 } : { username: "owner" } };
    throw new Error("Unexpected write");
  } };
  await assert.rejects(createSplitAdmin(client, tables).updateAdmin("operator", "revoke", "owner"),
    /Invalid administrator target/);
});

test("member directory filters expired and invalidated sessions and supports existing pagination", async () => {
  const data = {
    accounts: [{ username: "a", displayUsername: "Alice", authVersion: 2 }],
    administrators: [{ username: "a" }],
    activity: [{ username: "a", registered_at: 10, last_login: 20 }],
    sessions: [{ username: "a", authVersion: 2, expires_at: 101 },
      { username: "a", authVersion: 1, expires_at: 101 },
      { username: "a", authVersion: 2, expires_at: 100 }],
  };
  const client = { async send(command) {
    assert.ok(command instanceof ScanCommand);
    return { Items: data[command.input.TableName] };
  } };
  const admin = createSplitAdmin(client, { ...tables, activityTable: "activity" });
  const directory = await admin.adminMembers(100);
  assert.deepEqual(directory, [{ username: "Alice", admin: 1, registered_at: 10, last_login: 20, sessions: 1 }]);
  assert.equal(admin.memberPage(directory, new URLSearchParams("filter=active&q=LIC")).count, 1);
  assert.equal(admin.memberPage(directory, new URLSearchParams("filter=member")).count, 0);
  assert.equal(admin.memberPage(directory, new URLSearchParams("page=0")), null);
});
