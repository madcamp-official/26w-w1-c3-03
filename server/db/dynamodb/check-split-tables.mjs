import { DynamoDBClient, DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import { sqliteTables, createTableDefinition } from "./sqlite-table-schema.mjs";

// Check the created development tables before connecting a storage adapter.
const region = process.env.AWS_REGION ?? "ap-southeast-2";
if (region !== "ap-southeast-2") throw new Error("Expected project region ap-southeast-2");

const client = new DynamoDBClient({ region });
let failed = false;
try {
  for (const name of Object.keys(sqliteTables)) {
    const tableName = "flowcat-" + name.replaceAll("_", "-") + "-dev";
    const expected = createTableDefinition(name, tableName);
    try {
      const { Table } = await client.send(new DescribeTableCommand({ TableName: tableName }));
      const sameKeys = expected.KeySchema.every(key =>
        Table.KeySchema.some(actual => actual.AttributeName === key.AttributeName && actual.KeyType === key.KeyType));
      const sameTypes = expected.AttributeDefinitions.every(attribute =>
        Table.AttributeDefinitions.some(actual =>
          actual.AttributeName === attribute.AttributeName && actual.AttributeType === attribute.AttributeType));
      if (Table.TableStatus !== "ACTIVE" || !sameKeys || !sameTypes ||
          Table.KeySchema.length !== expected.KeySchema.length) {
        failed = true;
        console.error(tableName + ": incompatible or inactive");
      } else {
        console.log(tableName + ": ACTIVE, keys match");
      }
    } catch (error) {
      failed = true;
      console.error(tableName + ": " + (error.name ?? "Error"));
    }
  }
} finally {
  client.destroy();
}
if (failed) process.exitCode = 1;
