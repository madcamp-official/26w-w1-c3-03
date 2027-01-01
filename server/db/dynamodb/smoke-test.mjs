import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  DynamoDBClient, DescribeTableCommand, PutItemCommand, GetItemCommand, DeleteItemCommand,
} from "@aws-sdk/client-dynamodb";
import { STSClient, GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import { fromInstanceMetadata } from "@aws-sdk/credential-providers";

// EC2의 인스턴스 역할을 직접 사용해 개발 테이블만 검사한다.
// SDK 패키지는 실행 계획에 따라 별도 임시 폴더에 설치한다.
const region = "ap-southeast-2";
const tableName = "flowcat-chat-dev";
const expectedAccount = process.env.FLOWCAT_EXPECTED_ACCOUNT;
const expectedRole = "flowcat-firecamp-dynamodb-dev";
assert.match(expectedAccount ?? "", /^\d{12}$/, "Expected AWS project ID is required");

const runId = randomUUID();
const key = { PK: { S: "SMOKE#" + runId }, SK: { S: "CONNECTION_CHECK" } };
const credentials = fromInstanceMetadata({ timeout: 2000, maxRetries: 2, ec2MetadataV1Disabled: true });
const configuration = {
  region, credentials, maxAttempts: 2,
  requestHandler: { connectionTimeout: 3000, requestTimeout: 10000, throwOnRequestTimeout: true },
};
const db = new DynamoDBClient(configuration);
const sts = new STSClient(configuration);
const report = {
  runId, region, tableName, credentialSource: "EC2_INSTANCE_METADATA",
  nodeVersion: process.version, stages: [], cleanupVerified: false,
};
const request = (client, command) => client.send(command, { abortSignal: AbortSignal.timeout(20000) });
const read = () => request(db, new GetItemCommand({
  TableName: tableName, Key: key, ConsistentRead: true,
}));
const isOurs = item => item?.runId?.S === runId && item?.entityType?.S === "SMOKE_TEST";
const remove = () => request(db, new DeleteItemCommand({
  TableName: tableName, Key: key,
  ConditionExpression: "runId = :run AND entityType = :type",
  ExpressionAttributeValues: { ":run": { S: runId }, ":type": { S: "SMOKE_TEST" } },
}));

let phase = "identity";
let writeAttempted = false;
try {
  const identity = await request(sts, new GetCallerIdentityCommand({}));
  assert.equal(identity.Account, expectedAccount, "Unexpected AWS project");
  assert.ok(identity.Arn?.startsWith(
    "arn:aws:sts::" + expectedAccount + ":assumed-role/" + expectedRole + "/",
  ), "Unexpected EC2 role");
  report.roleArn = identity.Arn;
  report.stages.push("instance_role_verified");

  phase = "describe_table";
  const { Table: table } = await request(db, new DescribeTableCommand({ TableName: tableName }));
  assert.equal(table.TableStatus, "ACTIVE");
  assert.deepEqual(table.KeySchema, [
    { AttributeName: "PK", KeyType: "HASH" }, { AttributeName: "SK", KeyType: "RANGE" },
  ]);
  assert.ok(table.AttributeDefinitions.some(x => x.AttributeName === "PK" && x.AttributeType === "S"));
  assert.ok(table.AttributeDefinitions.some(x => x.AttributeName === "SK" && x.AttributeType === "S"));
  report.stages.push("table_active_and_keys_verified");

  phase = "put_item";
  writeAttempted = true;
  const createdAt = Date.now();
  await request(db, new PutItemCommand({
    TableName: tableName,
    Item: {
      ...key, entityType: { S: "SMOKE_TEST" }, runId: { S: runId },
      payload: { S: "flowcat-ec2-dynamodb-connection-check" },
      createdAt: { N: String(createdAt) },
      ttlExpiresAt: { N: String(Math.ceil(createdAt / 1000) + 3600) },
    },
    ConditionExpression: "attribute_not_exists(PK)",
  }));
  report.stages.push("put_succeeded");

  phase = "get_item";
  const { Item } = await read();
  assert.ok(isOurs(Item), "Test item was not read back");
  assert.equal(Item.payload.S, "flowcat-ec2-dynamodb-connection-check");
  assert.equal(Number(Item.createdAt.N), createdAt);
  report.stages.push("consistent_read_matched");

  phase = "delete_item";
  await remove();
  report.stages.push("delete_succeeded");

  phase = "verify_cleanup";
  assert.equal((await read()).Item, undefined, "Test item remains");
  report.cleanupVerified = true;
  report.stages.push("deletion_verified");
  report.ok = true;
} catch (error) {
  report.ok = false;
  report.failure = { phase, type: error?.name ?? "Error" };
  process.exitCode = 1;
} finally {
  if (writeAttempted && !report.cleanupVerified) {
    try {
      const current = await read();
      if (isOurs(current.Item)) await remove();
      else if (current.Item) throw new Error("Unexpected item owner");
      assert.equal((await read()).Item, undefined);
      report.cleanupVerified = true;
    } catch (error) {
      report.cleanupFailure = { type: error?.name ?? "Error" };
    }
  }
  // 자격 증명·AWS 예외 원문·일반 데이터는 출력하지 않는다.
  console.log(JSON.stringify(report));
  db.destroy();
  sts.destroy();
}
