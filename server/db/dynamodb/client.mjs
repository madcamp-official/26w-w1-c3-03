import { randomUUID } from "node:crypto";
import { DynamoDBClient, DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, QueryCommand, TransactWriteCommand, PutCommand, UpdateCommand, DeleteCommand, BatchGetCommand } from "@aws-sdk/lib-dynamodb";

import { accountKey, sessionKey, parallel } from "./model.mjs";
export { dayMs, dayOf, shard, accountKey, sessionKey, ttl, parallel } from "./model.mjs";
export const conflict = error => error?.name === "ConditionalCheckFailedException" ||
  error?.name === "TransactionConflictException" || error?.name === "TransactionCanceledException" &&
  error.CancellationReasons?.some(reason => ["ConditionalCheckFailed", "TransactionConflict"].includes(reason.Code));
export async function retry(action) {
  for (let attempt = 0; ; attempt++) {
    try { return await action(); }
    catch (error) {
      if (!conflict(error) || attempt >= 5) throw error;
      await new Promise(resolve => setTimeout(resolve, Math.min(100, 5 * 2 ** attempt)));
    }
  }
}
export function createDynamoClient({ tableName = process.env.DYNAMODB_TABLE_NAME, region = process.env.AWS_REGION,
  namespace = "", client, rawClient, trackKey = () => {} } = {}) {
  if (!tableName || !region) throw new Error("DYNAMODB_TABLE_NAME and AWS_REGION are required");
  if (region !== "ap-southeast-2") throw new Error("Project storage must use ap-southeast-2");
  if (namespace && (!tableName.endsWith("-dev") || !/^TEST#[a-f0-9-]+#$/.test(namespace))) throw new Error("Invalid test namespace");
  const raw = rawClient ?? new DynamoDBClient({ region, maxAttempts: 3,
    requestHandler: { connectionTimeout: 3000, requestTimeout: 10000, throwOnRequestTimeout: true } });
  const doc = client ?? DynamoDBDocumentClient.from(raw, { marshallOptions: { removeUndefinedValues: true } });
  const key = (PK, SK) => ({ PK: namespace + PK, SK });
  const send = command => doc.send(command, { abortSignal: AbortSignal.timeout(20000) });
  const table = { TableName: tableName };
  const get = async (PK, SK) => (await send(new GetCommand({ ...table, Key: key(PK, SK), ConsistentRead: true }))).Item;
  async function query(PK, prefix = "", limit = 20000, descending = false, takeOnly = false) {
    const items = [];
    let cursor;
    do {
      const page = await send(new QueryCommand({ ...table, KeyConditionExpression: "PK=:pk AND begins_with(SK,:prefix)",
        ExpressionAttributeValues: { ":pk": namespace + PK, ":prefix": prefix }, ConsistentRead: true,
        ScanIndexForward: !descending, ExclusiveStartKey: cursor, Limit: Math.min(1000, limit - items.length + 1) }));
      items.push(...(page.Items ?? []));
      if (takeOnly && items.length >= limit) return items.slice(0,limit);
      if (items.length > limit) throw new Error("DynamoDB query budget exceeded");
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    return items;
  }
  async function batchGet(keys, projection) {
    const items = [];
    const chunks = Array.from({length:Math.ceil(keys.length/100)},(_,i)=>keys.slice(i*100,(i+1)*100));
    await parallel(chunks,async chunk=>{
      let request = {[tableName]:{Keys:chunk.map(([pk,sk])=>key(pk,sk)),...(projection && {ProjectionExpression:projection}),ConsistentRead:true}};
      for(let attempt=0;;attempt++) {
        const response=await send(new BatchGetCommand({RequestItems:request}));
        items.push(...(response.Responses?.[tableName]??[]));
        request=response.UnprocessedKeys;
        if(!Object.keys(request??{}).length)break;
        if(attempt>=5)throw new Error("DynamoDB batch read incomplete");
        await new Promise(resolve=>setTimeout(resolve,20*2**attempt));
      }
    },3);
    return items;
  }
  async function range(PK,low,high,limit,descending=false){
    const items=[];let cursor;
    do{
      const page=await send(new QueryCommand({...table,KeyConditionExpression:"PK=:pk AND SK BETWEEN :low AND :high",
        ExpressionAttributeValues:{":pk":namespace+PK,":low":low,":high":high},ConsistentRead:true,
        ScanIndexForward:!descending,ExclusiveStartKey:cursor,Limit:limit-items.length}));
      items.push(...(page.Items??[]));cursor=page.LastEvaluatedKey;
    }while(cursor&&items.length<limit);
    return items;
  }
  const put = (PK, SK, item, condition = "attribute_not_exists(PK)") => ({ Put: { ...table,
    Item: { ...item, ...key(PK, SK), schemaVersion: 1 }, ConditionExpression: condition } });
  const update = (PK, SK, expression, values = {}, condition = "attribute_exists(PK)", names = {}) => ({ Update: {
    ...table, Key: key(PK, SK), UpdateExpression: expression, ConditionExpression: condition || undefined,
    ExpressionAttributeValues: Object.keys(values).length ? values : undefined,
    ExpressionAttributeNames: Object.keys(names).length ? names : undefined,
  } });
  const remove = (PK, SK) => ({ Delete: { ...table, Key: key(PK, SK) } });
  function guard(ops, session, admin = false) {
    if (!session) throw new Error("Authenticated write context required");
    const profileKey = key(accountKey(session.username), "PROFILE");
    const existing = ops.find(op => JSON.stringify((op.Update ?? op.Delete)?.Key) === JSON.stringify(profileKey));
    const condition = "authVersion=:guardVersion" + (admin ? " AND isAdmin=:guardAdmin" : "");
    const values = { ":guardVersion": session.authVersion, ...(admin ? { ":guardAdmin": true } : {}) };
    if (existing?.Update) {
      existing.Update.ConditionExpression = "(" + existing.Update.ConditionExpression + ") AND " + condition;
      Object.assign(existing.Update.ExpressionAttributeValues, values);
    } else ops.push({ ConditionCheck: { ...table, Key: profileKey, ConditionExpression: condition, ExpressionAttributeValues: values } });
    ops.push({ ConditionCheck: { ...table, Key: key(sessionKey(session.tokenHash), "META"),
      ConditionExpression: "expiresAt>:guardNow AND authVersion=:guardVersion",
      ExpressionAttributeValues: { ":guardNow": Date.now(), ":guardVersion": session.authVersion } } });
    return ops;
  }
  async function transact(ops, token = randomUUID()) {
    for (const op of ops) {
      const body = op.Put ?? op.Update ?? op.Delete;
      if (body) trackKey(body.Key ?? { PK: body.Item.PK, SK: body.Item.SK });
    }
    return send(new TransactWriteCommand({ TransactItems: ops, ClientRequestToken: token }));
  }
  async function single(op) {
    const body = op.Put ?? op.Update ?? op.Delete;
    trackKey(body.Key ?? { PK: body.Item.PK, SK: body.Item.SK });
    return send(op.Put ? new PutCommand(body) : op.Update ? new UpdateCommand(body) : new DeleteCommand(body));
  }
  async function init() {
    const { Table } = await raw.send(new DescribeTableCommand(table));
    if (Table.TableStatus !== "ACTIVE" || !Table.KeySchema.some(x => x.AttributeName === "PK" && x.KeyType === "HASH") ||
      !Table.KeySchema.some(x => x.AttributeName === "SK" && x.KeyType === "RANGE") ||
      !["PK", "SK"].every(name => Table.AttributeDefinitions.some(x => x.AttributeName === name && x.AttributeType === "S"))) {
      throw new Error("DynamoDB table is not compatible");
    }
    await get("SYSTEM", "SCHEMA");
    return Table;
  }
  return { tableName, region, namespace, raw, doc, key, get, query, range, batchGet, put, update, remove, guard, transact, single, init,
    destroy: () => raw.destroy() };
}

// 같은 통계 키의 증가분을 합쳐 트랜잭션의 중복 항목 갱신을 방지한다.
export function counters(db, changes) {
  const merged = new Map();
  for (const { day, bucket, fields } of changes) {
    const pk = "METRIC#" + day + "#" + bucket;
    const values = merged.get(pk) ?? {};
    for (const [name, amount] of Object.entries(fields)) values[name] = (values[name] ?? 0) + amount;
    merged.set(pk, values);
  }
  return Array.from(merged, ([pk, fields]) => {
    const names = {}, values = {}, terms = [];
    Object.entries(fields).forEach(([name, value], index) => { names["#f" + index] = name; values[":v" + index] = value; terms.push("#f" + index + " :v" + index); });
    Object.assign(values, { ":entity": "METRIC", ":schema": 1 });
    return db.update(pk, "COUNTS", "SET entityType=:entity, schemaVersion=:schema ADD " + terms.join(", "), values, "", names);
  });
}
