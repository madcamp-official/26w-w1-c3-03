import assert from "node:assert/strict";
import { test } from "node:test";
import { GetCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { createSplitAchievements } from "../db/dynamodb/split-achievements.mjs";

test("achievement sync guards the session and preserves larger prior counts", async () => {
  let writes;
  const client = { async send(command) {
    if (command instanceof GetCommand) return { Item: { clicks: 8, wins: 1, spins: 0, version: 2 } };
    if (command instanceof QueryCommand) return command.input.TableName === "counts"
      ? { Items: [{ clicks: 8, wins: 2, spins: 0 }] } : { Items: [] };
    if (command instanceof TransactWriteCommand) { writes = command.input.TransactItems; return {}; }
    throw new Error("Unexpected command");
  } };
  const store = createSplitAchievements(client, {
    countsTable: "counts", secretsTable: "secrets", accountsTable: "accounts", sessionsTable: "sessions",
  });
  const result = await store.sync("User", { source: "a".repeat(32), clicks: 3, wins: 2, spins: 0 },
    { username: "User", tokenHash: "b".repeat(64), authVersion: 1 });
  assert.equal(writes[2].Put.Item.clicks, 8);
  assert.equal(writes[2].Put.Item.wins, 2);
  assert.equal(writes[2].Put.ExpressionAttributeValues[":version"], 2);
  assert.deepEqual(result, { clicks: 8, wins: 2, spins: 0 });
});
