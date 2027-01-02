import { DescribeTableCommand } from "@aws-sdk/client-dynamodb";

// Logical table names and keys follow server/db/schema.sql.
// Identifier keys use strings so both historical numeric IDs and UUIDs fit.
export const sqliteTables = Object.freeze({
  accounts: ["username"],
  administrators: ["username"],
  account_activity: ["username"],
  sessions: ["token_hash"],
  cat_album: ["username", "cat"],
  album_imports: ["digest"],
  album_encounters: ["username", "request_id"],
  achievement_counts: ["username", "source"],
  achievement_secrets: ["username", "secret"],
  rooms: ["id"],
  participants: ["id"],
  board_entries: ["id"],
  board_reactions: ["entry", "author_emoji"],
  board_reply_targets: ["id"],
  board_photos: ["id"],
  daily_words: ["day"],
  daily_plays: ["day", "browser"],
  game_scores: ["game", "owner"],
  game_plays: ["day", "mode_game"],
  admin_events: ["id"],
  client_errors: ["id"],
  album_error_details: ["error_id"],
  server_events: ["id"],
});

// SQLite's numeric cat column remains numeric. Other key values are strings.
export function createTableDefinition(name, tableName) {
  const keys = sqliteTables[name];
  if (!keys || !tableName) throw new Error("Unknown table or missing table name");
  return {
    TableName: tableName,
    AttributeDefinitions: keys.map(key => ({
      AttributeName: key,
      AttributeType: key === "cat" ? "N" : "S",
    })),
    KeySchema: keys.map((key, index) => ({
      AttributeName: key,
      KeyType: index === 0 ? "HASH" : "RANGE",
    })),
    BillingMode: "PAY_PER_REQUEST",
    DeletionProtectionEnabled: true,
  };
}

const tableNames = environment => Object.freeze(Object.fromEntries(
  Object.keys(sqliteTables).map(name => [name, "flowcat-" + name.replaceAll("_", "-") + "-" + environment]),
));
export const splitDevelopmentTables = tableNames("dev");
export const splitProductionTables = tableNames("prod");
// Written to the rooms table by migrate-to-split.mjs. Production storage starts only when it is COMPLETE.
export const splitMigrationMarker = Object.freeze({ id: "SYSTEM#SPLIT_MIGRATION" });

// Only these tables hold items with ttlExpiresAt. Rooms, participants, posts and comments never expire.
export const expiringTables = Object.freeze(["sessions", "album_encounters", "board_entries", "client_errors", "album_error_details"]);

export async function validateSplitTable(client, name, tables = splitDevelopmentTables) {
  const TableName = tables[name];
  const expected = createTableDefinition(name, TableName);
  const { Table } = await client.send(new DescribeTableCommand({ TableName }), { abortSignal: AbortSignal.timeout(20000) });
  const keysMatch = Table?.KeySchema?.length === expected.KeySchema.length && expected.KeySchema.every(key =>
    Table.KeySchema.some(entry => entry.AttributeName === key.AttributeName && entry.KeyType === key.KeyType));
  const typesMatch = expected.AttributeDefinitions.every(attribute =>
    Table?.AttributeDefinitions?.some(entry =>
      entry.AttributeName === attribute.AttributeName && entry.AttributeType === attribute.AttributeType));
  if (Table?.TableStatus !== "ACTIVE" || !keysMatch || !typesMatch) {
    throw new Error(TableName + ": incompatible or inactive");
  }
}
