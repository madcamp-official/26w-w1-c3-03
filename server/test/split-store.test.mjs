import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatServer } from "../app.mjs";
import { createSplitStore } from "../db/dynamodb/split-store.mjs";
import { createTableDefinition, splitDevelopmentTables, splitProductionTables } from "../db/dynamodb/sqlite-table-schema.mjs";

test("the split driver rejects unknown environments and other regions before sending DynamoDB requests", async () => {
  const rawClient = { send() { assert.fail("unexpected AWS request"); } };
  for (const config of [
    { region: "ap-southeast-2", environment: "production" },
    { region: "us-east-1", environment: "dev" },
  ]) {
    await assert.rejects(createChatServer({ driver: "dynamodb-split", storageOptions: { rawClient, ...config } }),
      /requires ap-southeast-2 and DYNAMODB_SPLIT_ENV/);
  }
});

test("production split storage starts only after its own migration is complete", async () => {
  const schema = new Map(Object.entries(splitProductionTables).map(([name, table]) => [table, createTableDefinition(name, table)]));
  const start = marker => {
    const state = { destroyed: false };
    const rawClient = {
      async send({ input }) { return { Table: { TableStatus: "ACTIVE", ...schema.get(input.TableName) } }; },
      destroy() { state.destroyed = true; },
    };
    const client = { async send({ input }) {
      assert.equal(input.TableName, "flowcat-rooms-prod");
      return { Item: input.Key.id === "SYSTEM#SPLIT_MIGRATION" ? marker : undefined };
    } };
    return createSplitStore({ region: "ap-southeast-2", environment: "prod", rawClient, client }).then(
      store => ({ store, state }), error => ({ error, state }));
  };
  for (const marker of [undefined, { status: "IN_PROGRESS", source: "flowcat-chat-prod" }, { status: "COMPLETE", source: "flowcat-chat-dev" }]) {
    const { error, state } = await start(marker);
    assert.match(error.message, /migration is not complete/);
    assert.equal(state.destroyed, true);
  }
  const { store } = await start({ status: "COMPLETE", source: "flowcat-chat-prod" });
  assert.equal(store.driver, "dynamodb");
  await store.close();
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
