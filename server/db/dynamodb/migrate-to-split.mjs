import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DescribeTableCommand, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { GetCommand, PutCommand, ScanCommand, UpdateCommand, DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import catalog from "../../catalog.json" with { type: "json" };
import { secretIds } from "../../achievements.mjs";
import { boardEmojis, boardGroups, boardReactionLimit } from "../../community.mjs";
import { conflict, retry } from "./client.mjs";
import { parallel } from "./model.mjs";
import { splitDevelopmentTables, splitMigrationMarker as marker, splitProductionTables, sqliteTables, validateSplitTable } from "./sqlite-table-schema.mjs";
import { equivalent, keyId, keyOf, migrationVersion, planSplitMigration, sourceProjection } from "./split-migration-plan.mjs";

export const region = "ap-southeast-2";
// Each source has one fixed destination, so development and production data cannot be crossed.
export const destinations = { "flowcat-chat-dev": splitDevelopmentTables, "flowcat-chat-prod": splitProductionTables };

export const boardRules = { boardEmojis, boardGroups, boardReactionLimit, catCount: catalog.cats.length, secretIds };

export async function* scan(client, input) {
  let cursor;
  do {
    const page = await client.send(new ScanCommand({ ...input, ConsistentRead: true, ExclusiveStartKey: cursor }));
    yield* page.Items ?? [];
    cursor = page.LastEvaluatedKey;
  } while (cursor);
}

export async function readSplitPlan(client, source, now, { namespace = "" } = {}) {
  if (!Object.hasOwn(destinations, source) ||
      (namespace && (source !== "flowcat-chat-dev" || !/^TEST#[a-f0-9-]+#$/.test(namespace)))) {
    throw new Error("Unsupported migration source");
  }
  const rows = [];
  const messageFilter = "(begins_with(SK, :messagePrefix) OR #kind = :message)";
  // Keep the message projection separate so a board body or photo field cannot be read from a chat item.
  for (const legacyMessages of [false, true]) {
    const projection = legacyMessages
      ? { ProjectionExpression: "PK, SK, #kind, participantId, sentAt", ExpressionAttributeNames: {} }
      : sourceProjection(boardEmojis);
    const options = {
      TableName: source, ...projection,
      FilterExpression: (legacyMessages ? messageFilter : "NOT " + messageFilter) +
        (namespace ? " AND begins_with(PK, :namespace)" : ""),
      ExpressionAttributeNames: { ...projection.ExpressionAttributeNames, "#kind": "entityType" },
      ExpressionAttributeValues: { ":messagePrefix": "MESSAGE#", ":message": "MESSAGE", ...(namespace && { ":namespace": namespace }) },
    };
    for await (const row of scan(client, options)) {
      rows.push(namespace ? { ...row, PK: row.PK.slice(namespace.length) } : row);
    }
  }
  return planSplitMigration(rows, { source: source + (namespace ? "/" + namespace : ""), now, ...boardRules });
}

export function createSplitMigrationTarget(client, { source = "flowcat-chat-dev", namespace = "" } = {}) {
  if (!Object.hasOwn(destinations, source)) throw new Error("Unsupported migration source");
  if (namespace && (source !== "flowcat-chat-dev" || !/^TEST#[a-f0-9-]+#$/.test(namespace))) throw new Error("Invalid rehearsal namespace");
  const names = destinations[source];
  function scoped(table, value) {
    const partition = sqliteTables[table][0];
    return namespace ? { ...value, [partition]: namespace + value[partition] } : value;
  }
  function logical(table, value) {
    const partition = sqliteTables[table][0];
    return namespace ? { ...value, [partition]: value[partition].slice(namespace.length) } : value;
  }
  const get = async (table, key) => {
    const result = await client.send(new GetCommand({ TableName: names[table], Key: scoped(table, key), ConsistentRead: true }));
    return result.Item && logical(table, result.Item);
  };
  async function* items(table) {
    const filter = namespace ? { FilterExpression: "begins_with(#partition, :namespace)",
      ExpressionAttributeNames: { "#partition": sqliteTables[table][0] }, ExpressionAttributeValues: { ":namespace": namespace } } : {};
    for await (const item of scan(client, { TableName: names[table], ...filter })) yield logical(table, item);
  }
  async function putAbsent(table, item) {
    try {
      await client.send(new PutCommand({ TableName: names[table], Item: scoped(table, item),
        ConditionExpression: "attribute_not_exists(#partition)", ExpressionAttributeNames: { "#partition": sqliteTables[table][0] } }));
      return true;
    } catch (error) {
      if (conflict(error) && equivalent(await get(table, keyOf(table, item)), item)) return false;
      throw error;
    }
  }
  async function complete(plan) {
    await client.send(new UpdateCommand({ TableName: names.rooms, Key: scoped("rooms", marker),
      UpdateExpression: "SET #status = :complete", ConditionExpression: "digest = :digest",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":complete": "COMPLETE", ":digest": plan.digest },
    }));
  }
  return { get, items, putAbsent, complete };
}

function checkMarker(item, plan) {
  if (item && (item.digest !== plan.digest || item.source !== plan.source || item.referenceTime !== plan.now ||
      item.migrationVersion !== migrationVersion || !["IN_PROGRESS", "COMPLETE"].includes(item.status))) {
    throw new Error("Target belongs to a different source, reference time or plan");
  }
}

async function inspectTarget(target, plan, { partial = false, timestamp = Date.now() } = {}) {
  const seen = {}, missing = [];
  const current = await target.get("rooms", marker);
  checkMarker(current, plan);
  for (const [table, expected] of Object.entries(plan.tables)) {
    const keys = new Set();
    let matched = 0, expired = 0;
    for await (const item of target.items(table)) {
      if (table === "rooms" && item.id === marker.id) { checkMarker(item, plan); continue; }
      const key = keyId(table, item);
      if (keys.has(key) || !expected.has(key) || !equivalent(expected.get(key), item)) {
        throw new Error("Unexpected or different destination item in " + table);
      }
      keys.add(key);
      matched++;
    }
    for (const [key, item] of expected) {
      if (keys.has(key)) continue;
      if (item.ttlExpiresAt !== undefined && item.ttlExpiresAt * 1000 <= timestamp) expired++;
      else if (partial) missing.push([table, item]);
      else throw new Error("Missing destination item in " + table);
    }
    seen[table] = { matched, expired };
  }
  return { seen, missing, marker: current };
}

export async function verifySplitMigration(target, plan) {
  const { seen, marker: current } = await inspectTarget(target, plan);
  if (current?.status !== "COMPLETE") throw new Error("Target migration has not been marked complete");
  return seen;
}

export async function applySplitMigration(target, plan, { reread }) {
  const { missing, seen: initial, marker: current } = await inspectTarget(target, plan, { partial: true });
  if (!current) {
    // An unmarked destination must be empty, even if existing items happen to match.
    if (Object.values(initial).some(table => table.matched)) throw new Error("Destination is not empty");
    await target.putAbsent("rooms", { ...marker, status: "IN_PROGRESS", source: plan.source, referenceTime: plan.now,
      digest: plan.digest, migrationVersion });
  } else if (current.status === "COMPLETE" && missing.length) {
    throw new Error("Completed destination is missing items");
  }
  // Sequential writes leave at most one uncertain result if a write fails.
  let written = 0;
  for (const [table, item] of missing) {
    if (item.ttlExpiresAt !== undefined && item.ttlExpiresAt * 1000 <= Date.now()) continue;
    if (await retry(() => target.putAbsent(table, item))) written++;
  }
  const { seen } = await inspectTarget(target, plan);
  const latest = await reread();
  if (latest.digest !== plan.digest) throw new Error("Source changed during migration; destination was not certified");
  if (current?.status !== "COMPLETE") await target.complete(plan);
  return { written, seen };
}

function summarize(plan) {
  const { source, now, digest, sourceCounts, targetCounts, omittedMessageRows, preservedMessageCount, messageCountPolicy } = plan;
  return { source, referenceTime: now, digest, sourceCounts, targetCounts, omittedMessageRows, preservedMessageCount, messageCountPolicy };
}

export async function checkProject(expected) {
  if (!/^\d{12}$/.test(expected ?? "")) throw new Error("--expected-project is required");
  const sts = new STSClient({ region });
  try {
    const { Account } = await sts.send(new GetCallerIdentityCommand({}), { abortSignal: AbortSignal.timeout(20000) });
    if (Account !== expected) throw new Error("Unexpected AWS project");
  } finally { sts.destroy(); }
}

export async function checkSourceTable(raw, source) {
  const { Table } = await raw.send(new DescribeTableCommand({ TableName: source }), { abortSignal: AbortSignal.timeout(20000) });
  if (Table?.TableStatus !== "ACTIVE" || !equivalent(Table.KeySchema,
    [{ AttributeName: "PK", KeyType: "HASH" }, { AttributeName: "SK", KeyType: "RANGE" }]) ||
    !["PK", "SK"].every(key => Table.AttributeDefinitions.some(item => item.AttributeName === key && item.AttributeType === "S"))) {
    throw new Error("Incompatible source table");
  }
}

async function main() {
  const { values } = parseArgs({ options: { source: { type: "string" }, action: { type: "string", default: "plan" },
    "reference-time": { type: "string" }, "expected-project": { type: "string" },
    "confirm-plan": { type: "string" }, quiesced: { type: "boolean" } } });
  const { source, action } = values;
  const now = Number(values["reference-time"]);
  if (!["plan", "apply", "verify"].includes(action) || !Object.hasOwn(destinations, source) ||
      !/^\d+$/.test(values["reference-time"] ?? "") || !Number.isSafeInteger(now) || now <= 0 || now > Date.now()) {
    throw new Error("--source, --action and a fixed --reference-time in epoch milliseconds are required");
  }
  if (process.env.AWS_REGION && process.env.AWS_REGION !== region) throw new Error("Use ap-southeast-2");
  if (action === "apply" && (!values.quiesced || !/^[a-f0-9]{64}$/.test(values["confirm-plan"] ?? ""))) {
    throw new Error("Apply requires --quiesced and --confirm-plan with the reviewed digest");
  }
  if (action !== "plan") await checkProject(values["expected-project"]);
  const raw = new DynamoDBClient({ region, maxAttempts: 4 });
  try {
    await checkSourceTable(raw, source);
    const doc = DynamoDBDocumentClient.from(raw, { marshallOptions: { removeUndefinedValues: true } });
    const client = { send: command => doc.send(command, { abortSignal: AbortSignal.timeout(20000) }) };
    const read = () => readSplitPlan(client, source, now);
    const plan = await read();
    if (action === "plan") { console.log(JSON.stringify(summarize(plan), null, 2)); return; }
    if (action === "apply" && plan.digest !== values["confirm-plan"]) throw new Error("Source plan digest changed");
    await parallel(Object.keys(sqliteTables), name => validateSplitTable(raw, name, destinations[source]));
    const target = createSplitMigrationTarget(client, { source });
    const result = action === "apply" ? await applySplitMigration(target, plan, { reread: read }) :
      { seen: await verifySplitMigration(target, plan) };
    console.log(JSON.stringify({ ...summarize(plan), ...result }, null, 2));
  } finally { raw.destroy(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    // Report the failure without emitting item contents, keys or AWS credentials.
    console.error(error.name + ": " + (/^[A-Za-z0-9 ._:/;-]+$/.test(error.message) ? error.message : "Migration failed"));
    process.exitCode = 1;
  });
}
