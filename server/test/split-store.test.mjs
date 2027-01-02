import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatServer } from "../app.mjs";
import { createTableDefinition, splitDevelopmentTables } from "../db/dynamodb/sqlite-table-schema.mjs";

test("the split driver rejects production and other regions before sending DynamoDB requests", async () => {
  const rawClient = { send() { assert.fail("unexpected AWS request"); } };
  for (const config of [
    { region: "ap-southeast-2", environment: "prod" },
    { region: "us-east-1", environment: "dev" },
  ]) {
    await assert.rejects(createChatServer({ driver: "dynamodb-split", storageOptions: { rawClient, ...config } }),
      /only ap-southeast-2 development tables/);
  }
});

test("the server refuses to start when a development table has an incompatible key", async () => {
  const inspected = new Set();
  let destroyed = false;
  const schema = new Map(Object.entries(splitDevelopmentTables).map(([name, table]) => [table, createTableDefinition(name, table)]));
  const rawClient = {
    async send(command) {
      const { TableName } = command.input;
      inspected.add(TableName);
      const { KeySchema, AttributeDefinitions } = schema.get(TableName);
      return { Table: { TableStatus: "ACTIVE", KeySchema: TableName === splitDevelopmentTables.board_reactions
        ? KeySchema.slice(0, 1) : KeySchema, AttributeDefinitions } };
    },
    destroy() { destroyed = true; },
  };
  const client = { send() { assert.fail("incompatible tables must be rejected before data access"); } };
  await assert.rejects(createChatServer({ driver: "dynamodb-split",
    storageOptions: { environment: "dev", region: "ap-southeast-2", rawClient, client },
  }), /flowcat-board-reactions-dev: incompatible/);
  assert.deepEqual(inspected, new Set(Object.values(splitDevelopmentTables)));
  assert.equal(destroyed, true);
});
