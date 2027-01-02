import { GetCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { publicTitle, secretIds } from "../../achievements.mjs";
import { retry } from "./client.mjs";

export function createSplitAchievements(client, { countsTable, secretsTable, accountsTable, sessionsTable }) {
  const names = [countsTable, secretsTable, accountsTable, sessionsTable];
  if (!names.every(Boolean) || new Set(names).size !== names.length) throw new Error("Invalid achievement tables");

  async function query(table, username) {
    const items = [];
    let cursor;
    do {
      const result = await client.send(new QueryCommand({
        TableName: table, KeyConditionExpression: "username = :username",
        ExpressionAttributeValues: { ":username": username }, ConsistentRead: true, ExclusiveStartKey: cursor,
      }));
      items.push(...(result.Items ?? []));
      if (items.length > 20000) throw new Error("Achievement query budget exceeded");
      cursor = result.LastEvaluatedKey;
    } while (cursor);
    return items;
  }

  async function syncAchievements(username, snapshot, session) {
    const { source, clicks, wins, spins, secrets = [] } = snapshot ?? {};
    if (typeof source !== "string" || !/^[a-f0-9]{32}$/.test(source) ||
        ![clicks, wins, spins].every(value => Number.isInteger(value) && value >= 0 && value <= 2147483647) ||
        !Array.isArray(secrets) || secrets.length > secretIds.size ||
        secrets.some(id => !secretIds.has(id) || !publicTitle(id))) return null;
    if (!session || session.username.toLowerCase() !== username.toLowerCase()) throw new Error("Invalid session");
    const owner = username.toLowerCase();
    return retry(async () => {
      const [existing, oldSecrets] = await Promise.all([
        client.send(new GetCommand({ TableName: countsTable, Key: { username: owner, source }, ConsistentRead: true })),
        query(secretsTable, owner),
      ]);
      const old = existing.Item;
      const next = { username: owner, source, version: (old?.version ?? 0) + 1 };
      for (const [field, value] of Object.entries({ clicks, wins, spins })) {
        next[field] = Math.max(old?.[field] ?? 0, value);
      }
      const updateSource = ["clicks", "wins", "spins"].some(field => next[field] > (old?.[field] ?? 0));
      const now = Date.now();
      const known = new Set(oldSecrets.map(item => item.secret));
      const newSecrets = [...new Set(secrets)].filter(secret => !known.has(secret));
      const items = [
        { ConditionCheck: { TableName: accountsTable, Key: { username: owner },
          ConditionExpression: "authVersion = :version", ExpressionAttributeValues: { ":version": session.authVersion } } },
        { ConditionCheck: { TableName: sessionsTable, Key: { token_hash: session.tokenHash },
          ConditionExpression: "username = :username AND authVersion = :version AND expires_at > :now",
          ExpressionAttributeValues: { ":username": owner, ":version": session.authVersion, ":now": now } } },
        ...(updateSource ? [{ Put: { TableName: countsTable, Item: next,
          ConditionExpression: old ? "#version = :version" : "attribute_not_exists(username)",
          ...(old ? { ExpressionAttributeNames: { "#version": "version" },
            ExpressionAttributeValues: { ":version": old.version } } : {}) } }] : []),
        ...newSecrets.map(secret => ({ Put: { TableName: secretsTable, Item: { username: owner, secret },
          ConditionExpression: "attribute_not_exists(username)" } })),
      ];
      if (items.length > 2) await client.send(new TransactWriteCommand({ TransactItems: items }));
      return readAchievements(owner);
    });
  }

  async function readAchievements(owner) {
    const [counts, allSecrets] = await Promise.all([query(countsTable, owner), query(secretsTable, owner)]);
    const total = { clicks: 0, wins: 0, spins: 0 };
    for (const row of counts) for (const field of Object.keys(total)) {
      total[field] += row[field];
      if (!Number.isSafeInteger(total[field])) throw new Error("Achievement count exceeded");
    }
    if (allSecrets.length) total.secrets = allSecrets.map(item => item.secret).sort();
    return total;
  }
  return { sync: syncAchievements, syncAchievements, readAchievements };
}
