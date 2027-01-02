import { GetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";

// These operations are the first part of the split-table adapter.
// The application still uses the existing adapter until all repositories exist.
export function createSplitAccounts(client, { accountsTable, activityTable, sessionsTable, administratorsTable }) {
  if (!accountsTable || !activityTable || accountsTable === activityTable) {
    throw new Error("Distinct accounts and activity tables are required");
  }

  async function find(username) {
    const key = username.toLowerCase();
    const response = await client.send(new GetCommand({
      TableName: accountsTable,
      Key: { username: key },
      ConsistentRead: true,
    }));
    const item = response.Item;
    return item ? { ...item, username: item.displayUsername,
      salt: Buffer.from(item.salt), password_hash: Buffer.from(item.password_hash) } : null;
  }

  async function session(hash, now) {
    if (!sessionsTable || !administratorsTable) throw new Error("Session tables are required");
    if (!/^[a-f0-9]{64}$/.test(hash)) return null;
    const result = await client.send(new GetCommand({
      TableName: sessionsTable, Key: { token_hash: hash }, ConsistentRead: true,
    }));
    const entry = result.Item;
    if (!entry || entry.expires_at <= now) return null;
    const profile = await find(entry.username);
    if (!profile || profile.authVersion !== entry.authVersion) return null;
    const admin = await client.send(new GetCommand({
      TableName: administratorsTable, Key: { username: entry.username }, ConsistentRead: true,
    }));
    return { username: profile.username, is_admin: Number(!!admin.Item),
      authVersion: profile.authVersion, tokenHash: hash, expiresAt: entry.expires_at };
  }

  async function owner(hash, now) {
    return (await session(hash, now))?.username ?? null;
  }

  async function member(username) {
    const profile = await find(username);
    if (!profile) return undefined;
    const result = await client.send(new GetCommand({
      TableName: administratorsTable, Key: { username: username.toLowerCase() }, ConsistentRead: true,
    }));
    return result.Item ? undefined : { username: profile.username };
  }

  async function login(expected, key, tokenHash, expiresAt, previousHash, now) {
    if (!sessionsTable) throw new Error("Session table is required");
    const username = expected.username.toLowerCase();
    const previous = previousHash ? await client.send(new GetCommand({
      TableName: sessionsTable, Key: { token_hash: previousHash }, ConsistentRead: true,
    })) : {};
    const items = [
      { Update: {
        TableName: accountsTable, Key: { username },
        UpdateExpression: "ADD sessionSetVersion :one",
        ConditionExpression: "authVersion = :version AND passwordVersion = :passwordVersion AND password_hash = :password",
        ExpressionAttributeValues: { ":one": 1, ":version": expected.authVersion,
          ":passwordVersion": expected.passwordVersion, ":password": key },
      } },
      { Update: {
        TableName: activityTable, Key: { username },
        UpdateExpression: "SET last_login = :now",
        ConditionExpression: "attribute_exists(username)",
        ExpressionAttributeValues: { ":now": now },
      } },
      { Put: {
        TableName: sessionsTable,
        Item: { token_hash: tokenHash, username, expires_at: expiresAt,
          authVersion: expected.authVersion, ttlExpiresAt: Math.ceil(expiresAt / 1000) },
        ConditionExpression: "attribute_not_exists(token_hash)",
      } },
    ];
    if (previous.Item && previousHash !== tokenHash) {
      items.push({ Delete: {
        TableName: sessionsTable, Key: { token_hash: previousHash },
        ConditionExpression: "username = :owner AND authVersion = :version",
        ExpressionAttributeValues: { ":owner": previous.Item.username, ":version": previous.Item.authVersion },
      } });
      if (previous.Item.username !== username) {
        items.push({ Update: {
          TableName: accountsTable, Key: { username: previous.Item.username },
          UpdateExpression: "ADD sessionSetVersion :one",
          ConditionExpression: "attribute_exists(username)",
          ExpressionAttributeValues: { ":one": 1 },
        } });
      }
    }
    try {
      await client.send(new TransactWriteCommand({ TransactItems: items }));
      return true;
    } catch (error) {
      if (error.name === "TransactionCanceledException") {
        const current = await find(expected.username);
        if (!current || current.authVersion !== expected.authVersion ||
            current.passwordVersion !== expected.passwordVersion ||
            !current.password_hash.equals(Buffer.from(key))) return false;
      }
      throw error;
    }
  }

  async function logout(tokenHash) {
    const response = await client.send(new GetCommand({
      TableName: sessionsTable, Key: { token_hash: tokenHash }, ConsistentRead: true,
    }));
    const entry = response.Item;
    if (!entry) return;
    await client.send(new TransactWriteCommand({ TransactItems: [
      { Delete: {
        TableName: sessionsTable, Key: { token_hash: tokenHash },
        ConditionExpression: "username = :owner AND authVersion = :version",
        ExpressionAttributeValues: { ":owner": entry.username, ":version": entry.authVersion },
      } },
      { Update: {
        TableName: accountsTable, Key: { username: entry.username },
        UpdateExpression: "ADD sessionSetVersion :one",
        ConditionExpression: "attribute_exists(username)",
        ExpressionAttributeValues: { ":one": 1 },
      } },
    ] }));
  }

  async function signup(username, salt, passwordHash, registeredAt = Date.now()) {
    const key = username.toLowerCase();
    try {
      await client.send(new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: accountsTable,
              Item: {
                username: key,
                displayUsername: username,
                salt,
                password_hash: passwordHash,
                authVersion: 0,
                passwordVersion: 0,
                sessionSetVersion: 0,
              },
              ConditionExpression: "attribute_not_exists(username)",
            },
          },
          {
            Put: {
              TableName: activityTable,
              Item: { username: key, registered_at: registeredAt, last_login: null },
              ConditionExpression: "attribute_not_exists(username)",
            },
          },
        ],
      }));
      return { changes: 1 };
    } catch (error) {
      if (error.name === "TransactionCanceledException" && await find(username)) {
        return { changes: 0 };
      }
      throw error;
    }
  }

  return { find, signup, session, owner, member, login, logout };
}
