import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CreateTableCommand, DescribeContinuousBackupsCommand, DescribeTableCommand, DescribeTimeToLiveCommand, DynamoDBClient,
  UpdateContinuousBackupsCommand, UpdateTimeToLiveCommand } from "@aws-sdk/client-dynamodb";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import { parallel } from "./model.mjs";
import { createTableDefinition, expiringTables, splitProductionTables, sqliteTables, validateSplitTable } from "./sqlite-table-schema.mjs";

const region = "ap-southeast-2";
const ttlAttribute = "ttlExpiresAt";
const recoveryDays = 35;
const sleep = ms => new Promise(done => setTimeout(done, ms));

// Actions used by the split-*.mjs runtime. Tables are listed one by one so that
// Scan is never granted on the single table flowcat-chat-prod.
export function splitProductionPolicy(project) {
  if (!/^\d{12}$/.test(project ?? "")) throw new Error("A 12-digit AWS project number is required");
  return {
    Version: "2012-10-17",
    Statement: [{
      Sid: "FlowcatSplitProductionTablesOnly",
      Effect: "Allow",
      Action: ["BatchGetItem", "ConditionCheckItem", "DeleteItem", "DescribeTable", "GetItem", "PutItem", "Query", "Scan", "UpdateItem"]
        .map(action => "dynamodb:" + action),
      Resource: Object.values(splitProductionTables).map(name => `arn:aws:dynamodb:${region}:${project}:table/${name}`),
      Condition: { Bool: { "aws:SecureTransport": "true" } },
    }],
  };
}

async function describe(client, TableName) {
  try { return (await client.send(new DescribeTableCommand({ TableName }))).Table; }
  catch (error) { if (error.name === "ResourceNotFoundException") return null; throw error; }
}

async function inspect(client, name) {
  const TableName = splitProductionTables[name];
  const table = await describe(client, TableName);
  if (!table) return { table: TableName, status: "MISSING" };
  const [ttl, backups] = await Promise.all([
    client.send(new DescribeTimeToLiveCommand({ TableName })),
    client.send(new DescribeContinuousBackupsCommand({ TableName })),
  ]);
  const recovery = backups.ContinuousBackupsDescription.PointInTimeRecoveryDescription;
  const { TimeToLiveStatus, AttributeName } = ttl.TimeToLiveDescription;
  return { table: TableName, status: table.TableStatus, onDemand: table.BillingModeSummary?.BillingMode === "PAY_PER_REQUEST",
    deletionProtection: table.DeletionProtectionEnabled === true,
    ttl: ["ENABLED", "ENABLING"].includes(TimeToLiveStatus) ? AttributeName : null,
    recoveryDays: recovery?.PointInTimeRecoveryStatus === "ENABLED" ? recovery.RecoveryPeriodInDays : 0 };
}

const expectedTtl = name => expiringTables.includes(name) ? ttlAttribute : null;

// Create only what is missing. An existing table with other keys or protection stops the run.
async function prepare(client, name) {
  const TableName = splitProductionTables[name];
  let created = false;
  if (!await describe(client, TableName)) {
    await client.send(new CreateTableCommand(createTableDefinition(name, TableName)));
    created = true;
  }
  for (let attempt = 0; (await describe(client, TableName))?.TableStatus !== "ACTIVE"; attempt++) {
    if (attempt >= 60) throw new Error(TableName + ": not ACTIVE in time");
    await sleep(1000);
  }
  await validateSplitTable(client, name, splitProductionTables);
  const current = await inspect(client, name);
  if (!current.onDemand || !current.deletionProtection) throw new Error(TableName + ": unexpected existing settings");
  if (expectedTtl(name) && !current.ttl) {
    await client.send(new UpdateTimeToLiveCommand({ TableName,
      TimeToLiveSpecification: { AttributeName: ttlAttribute, Enabled: true } }));
  }
  for (let attempt = 0; current.recoveryDays !== recoveryDays; attempt++) {
    try {
      await client.send(new UpdateContinuousBackupsCommand({ TableName,
        PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true, RecoveryPeriodInDays: recoveryDays } }));
      break;
    } catch (error) {
      // Backups are still being enabled right after a table is created.
      if (error.name !== "ContinuousBackupsUnavailableException" || attempt >= 30) throw error;
      await sleep(2000);
    }
  }
  return created;
}

async function verify(client, name) {
  await validateSplitTable(client, name, splitProductionTables);
  const state = await inspect(client, name);
  if (!state.onDemand || !state.deletionProtection || state.ttl !== expectedTtl(name) || state.recoveryDays !== recoveryDays) {
    throw new Error(state.table + ": settings differ " + JSON.stringify(state));
  }
  return state;
}

async function main() {
  const { values } = parseArgs({ options: { action: { type: "string", default: "plan" }, "expected-project": { type: "string" } } });
  const { action } = values, project = values["expected-project"];
  if (!["plan", "apply", "verify", "policy"].includes(action)) throw new Error("--action must be plan, apply, verify or policy");
  const policy = splitProductionPolicy(project);
  if (action === "policy") { console.log(JSON.stringify(policy, null, 2)); return; }
  if (process.env.AWS_REGION && process.env.AWS_REGION !== region) throw new Error("Use ap-southeast-2");
  const sts = new STSClient({ region });
  try {
    const { Account } = await sts.send(new GetCallerIdentityCommand({}), { abortSignal: AbortSignal.timeout(20000) });
    if (Account !== project) throw new Error("Unexpected AWS project");
  } finally { sts.destroy(); }
  const raw = new DynamoDBClient({ region, maxAttempts: 6 });
  const client = { send: command => raw.send(command, { abortSignal: AbortSignal.timeout(20000) }) };
  try {
    const names = Object.keys(sqliteTables);
    const run = { plan: inspect, apply: prepare, verify }[action];
    const errors = [];
    await parallel(names, async name => {
      try { console.log(JSON.stringify({ name, result: await run(client, name) })); }
      catch (error) { errors.push(name + ": " + error.name + " " + error.message); }
    }, 5);
    if (errors.length) throw new Error(errors.join("\n"));
  } finally { raw.destroy(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
