import { GetCommand, TransactGetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { conflict, retry } from "./client.mjs";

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
    if (!result.Item || result.Item.expires_at <= now) return null;
    const username = result.Item.username;
    // A grant/demotion changes both the role and the auth version. Read them together.
    const { Responses } = await retry(() => client.send(new TransactGetCommand({ TransactItems: [
      { Get: { TableName: sessionsTable, Key: { token_hash: hash } } },
      { Get: { TableName: accountsTable, Key: { username }, ProjectionExpression: "displayUsername, authVersion" } },
      { Get: { TableName: administratorsTable, Key: { username } } },
    ] })));
    const [entry, profile, admin] = Responses.map(response => response.Item);
    if (!entry || entry.username !== username || entry.expires_at <= now ||
        !profile || profile.authVersion !== entry.authVersion) return null;
    return { username: profile.displayUsername, is_admin: Number(!!admin),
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

  async function loginOnce(expected, key, tokenHash, expiresAt, previousHash, now) {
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
      if (conflict(error)) {
        const current = await find(expected.username);
        if (!current || current.authVersion !== expected.authVersion ||
            current.passwordVersion !== expected.passwordVersion ||
            !current.password_hash.equals(Buffer.from(key))) return false;
      }
      throw error;
    }
  }

  async function logoutOnce(tokenHash) {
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

  async function signupOnce(username, salt, passwordHash, registeredAt = Date.now()) {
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
      if (conflict(error) && await find(username)) {
        return { changes: 0 };
      }
      throw error;
    }
  }

  return { find, session, owner, member,
    signup: (...args) => retry(() => signupOnce(...args)),
    login: (...args) => retry(() => loginOnce(...args)),
    logout: hash => retry(() => logoutOnce(hash)),
  };
}
