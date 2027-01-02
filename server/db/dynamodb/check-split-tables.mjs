import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { splitDevelopmentTables, validateSplitTable } from "./sqlite-table-schema.mjs";

// Check the created development tables before connecting a storage adapter.
const region = process.env.AWS_REGION ?? "ap-southeast-2";
if (region !== "ap-southeast-2") throw new Error("Expected project region ap-southeast-2");

const client = new DynamoDBClient({ region });
let failed = false;
try {
  for (const [name, tableName] of Object.entries(splitDevelopmentTables)) {
    try {
      await validateSplitTable(client, name);
      console.log(tableName + ": ACTIVE, keys match");
    } catch (error) {
      failed = true;
      console.error(tableName + ": " + (error.name ?? "Error"));
    }
  }
} finally {
  client.destroy();
}
if (failed) process.exitCode = 1;
