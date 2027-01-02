// Write the data of the split tables back to the single table, so the previous driver can serve it again.
// Old chat rows in the single table are neither read in full, changed nor deleted.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, DynamoDBDocumentClient, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { boardRules, checkProject, checkSourceTable, createSplitMigrationTarget, destinations, region, scan } from "./migrate-to-split.mjs";
import { parallel } from "./model.mjs";
import { splitMigrationMarker as marker, sqliteTables, validateSplitTable } from "./sqlite-table-schema.mjs";
import { checkSingleTableIdle, planSplitRollback } from "./split-rollback-plan.mjs";

const isMessage = "(begins_with(SK, :messagePrefix) OR #kind = :message)";

export function createSplitRollback(client, { source, now, namespace = "" }) {
  const split = createSplitMigrationTarget(client, { source, namespace }); // also validates source and namespace
  const origin = source + (namespace ? "/" + namespace : "");

  async function readSingle() {
    const rows = [];
    for (const messages of [false, true]) {
      const input = { TableName: source, FilterExpression: (messages ? isMessage : "NOT " + isMessage) +
        (namespace ? " AND begins_with(PK, :namespace)" : ""),
      ExpressionAttributeNames: { "#kind": "entityType" },
      ExpressionAttributeValues: { ":messagePrefix": "MESSAGE#", ":message": "MESSAGE", ...(namespace && { ":namespace": namespace }) },
      // The text of an old chat message never leaves the table.
      ...(messages && { ProjectionExpression: "PK, SK, #kind, participantId, sentAt" }) };
      for await (const row of scan(client, input)) rows.push({ ...row, PK: row.PK.slice(namespace.length) });
    }
    return rows;
  }
  async function readSplit() {
    const names = Object.keys(sqliteTables);
    const tables = await parallel(names, async table => {
      const items = [];
      for await (const item of split.items(table)) items.push(item);
      return items;
    });
    return Object.fromEntries(names.map((table, index) => [table, tables[index]]));
  }
  async function readMarker(...statuses) {
    const item = await split.get("rooms", marker);
    if (item?.source !== origin || !statuses.includes(item.status)) {
      throw new Error("Split tables are not in the expected state: " + (item?.status ?? "no migration marker"));
    }
    return item;
  }
  async function plan() {
    const current = await readMarker("COMPLETE", "ROLLING_BACK", "ROLLED_BACK");
    const [splitItems, rows] = await Promise.all([readSplit(), readSingle()]);
    // Once a rollback has started, the single table holds newer data on purpose.
    if (current.status === "COMPLETE") checkSingleTableIdle(rows, current.referenceTime);
    return { status: current.status, ...planSplitRollback(splitItems, rows, { source: origin, now, ...boardRules }) };
  }
  const mark = (status, digest) => client.send(new UpdateCommand({ TableName: destinations[source].rooms,
    Key: { id: namespace + marker.id },
    UpdateExpression: "SET #status = :status, rollbackDigest = :digest, rollbackReferenceTime = :now",
    ConditionExpression: "#status IN (:complete, :rolling)", ExpressionAttributeNames: { "#status": "status" },
    ExpressionAttributeValues: { ":status": status, ":digest": digest, ":now": now, ":complete": "COMPLETE", ":rolling": "ROLLING_BACK" },
  }));

  async function apply(digest) {
    // After ROLLED_BACK the single table serves users again. Applying once more would erase their new data.
    await readMarker("COMPLETE", "ROLLING_BACK");
    const first = await plan();
    if (first.digest !== digest) throw new Error("Rollback plan digest changed");
    // From here the split driver refuses to start, so no new data can arrive there.
    await mark("ROLLING_BACK", digest);
    const check = key => { if (key.SK.startsWith("MESSAGE#")) throw new Error("Refusing to change a chat row"); };
    await parallel(first.puts, item => {
      check(item);
      return client.send(new PutCommand({ TableName: source, Item: { ...item, PK: namespace + item.PK } }));
    });
    await parallel(first.deletes, key => {
      check(key);
      return client.send(new DeleteCommand({ TableName: source, Key: { ...key, PK: namespace + key.PK } }));
    });
    const last = await plan();
    if (last.digest !== digest || last.puts.length || last.deletes.length) {
      throw new Error("Tables changed during the rollback; the single table was not certified");
    }
    await mark("ROLLED_BACK", digest);
    return { ...last, status: "ROLLED_BACK", changes: first.changes, written: first.puts.length, removed: first.deletes.length };
  }
  // Run before the previous driver starts. Its first write makes the two copies differ.
  async function verify() {
    await readMarker("ROLLED_BACK");
    const result = await plan();
    if (result.puts.length || result.deletes.length) throw new Error("Single table does not match the split tables");
    return result;
  }
  return { plan, apply, verify };
}

async function main() {
  const { values } = parseArgs({ options: { table: { type: "string" }, action: { type: "string", default: "plan" },
    "reference-time": { type: "string" }, "expected-project": { type: "string" },
    "confirm-plan": { type: "string" }, quiesced: { type: "boolean" } } });
  const { table, action } = values, now = Number(values["reference-time"]);
  if (!["plan", "apply", "verify"].includes(action) || !Object.hasOwn(destinations, table) ||
      !/^\d+$/.test(values["reference-time"] ?? "") || !Number.isSafeInteger(now) || now <= 0 || now > Date.now()) {
    throw new Error("--table, --action and a fixed --reference-time in epoch milliseconds are required");
  }
  if (process.env.AWS_REGION && process.env.AWS_REGION !== region) throw new Error("Use ap-southeast-2");
  if (action === "apply" && (!values.quiesced || !/^[a-f0-9]{64}$/.test(values["confirm-plan"] ?? ""))) {
    throw new Error("Apply requires --quiesced and --confirm-plan with the reviewed digest");
  }
  if (action !== "plan") await checkProject(values["expected-project"]);
  const raw = new DynamoDBClient({ region, maxAttempts: 4 });
  try {
    await checkSourceTable(raw, table);
    await parallel(Object.keys(sqliteTables), name => validateSplitTable(raw, name, destinations[table]));
    const doc = DynamoDBDocumentClient.from(raw, { marshallOptions: { removeUndefinedValues: true } });
    const client = { send: command => doc.send(command, { abortSignal: AbortSignal.timeout(20000) }) };
    const rollback = createSplitRollback(client, { source: table, now });
    const { puts, deletes, ...summary } = await rollback[action](values["confirm-plan"]);
    console.log(JSON.stringify({ ...summary, pendingPuts: puts.length, pendingDeletes: deletes.length }, null, 2));
  } finally { raw.destroy(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    // Report the failure without emitting item contents, keys or AWS credentials.
    console.error(error.name + ": " + (/^[A-Za-z0-9 _:;,-]+$/.test(error.message) ? error.message : "Rollback failed"));
    process.exitCode = 1;
  });
}
