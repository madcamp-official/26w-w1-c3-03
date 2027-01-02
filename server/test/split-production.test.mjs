import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { splitProductionPolicy } from "../db/dynamodb/prepare-split-production.mjs";
import { expiringTables, splitDevelopmentTables, splitProductionTables, sqliteTables } from "../db/dynamodb/sqlite-table-schema.mjs";

test("split production names never overlap development or the live single table", () => {
  const names = Object.values(splitProductionTables);
  assert.equal(new Set(names).size, 23);
  assert.ok(names.every(name => /^flowcat-[a-z-]+-prod$/.test(name) && name !== "flowcat-chat-prod"));
  assert.ok(!names.some(name => Object.values(splitDevelopmentTables).includes(name)));
  assert.ok(expiringTables.every(name => Object.hasOwn(sqliteTables, name)));
});

test("split production policy lists exactly 23 tables and covers every command the runtime sends", () => {
  const [statement, ...rest] = splitProductionPolicy("123456789012").Statement;
  assert.equal(rest.length, 0);
  assert.deepEqual(statement.Resource.map(arn => arn.split("/")[1]).sort(), Object.values(splitProductionTables).sort());
  assert.ok(![...statement.Resource, ...statement.Action].some(value => value.includes("*")));
  assert.throws(() => splitProductionPolicy("not-a-project"));

  // Transactions are authorized through the action of each item, except for reads.
  const folder = new URL("../db/dynamodb/", import.meta.url);
  const needed = new Set(["dynamodb:DescribeTable"]);
  const item = { Put: "PutItem", Update: "UpdateItem", Delete: "DeleteItem", ConditionCheck: "ConditionCheckItem" };
  for (const file of readdirSync(folder).filter(name => /^split-(?!migration)/.test(name))) {
    const source = readFileSync(new URL(file, folder), "utf8");
    for (const [, command] of source.matchAll(/new (\w+)Command\(/g)) {
      if (command === "TransactWrite") continue;
      needed.add("dynamodb:" + ({ Get: "GetItem", TransactGet: "GetItem", BatchGet: "BatchGetItem", Put: "PutItem",
        Update: "UpdateItem", Delete: "DeleteItem" }[command] ?? command));
    }
    for (const [, type] of source.matchAll(/\b(Put|Update|Delete|ConditionCheck): /g)) needed.add("dynamodb:" + item[type]);
  }
  assert.deepEqual([...needed].sort(), [...statement.Action].sort());
});
