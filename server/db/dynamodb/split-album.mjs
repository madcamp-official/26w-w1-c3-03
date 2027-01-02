import { GetCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { createHash } from "node:crypto";
import { retry } from "./client.mjs";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function createSplitAlbum(client, { albumsTable, encountersTable, accountsTable, sessionsTable, importsTable, size }) {
  if (![albumsTable, encountersTable, accountsTable, sessionsTable].every(Boolean) ||
      new Set([albumsTable, encountersTable, accountsTable, sessionsTable]).size !== 4 ||
      !Number.isSafeInteger(size) || size < 1) throw new Error("Invalid album configuration");

  async function load(username) {
    const rows = [];
    let cursor;
    do {
      const result = await client.send(new QueryCommand({
        TableName: albumsTable, KeyConditionExpression: "username = :username",
        ExpressionAttributeValues: { ":username": username.toLowerCase() },
        ConsistentRead: true, ExclusiveStartKey: cursor,
      }));
      rows.push(...(result.Items ?? []));
      cursor = result.LastEvaluatedKey;
    } while (cursor);
    const entries = Array(size).fill(null);
    for (const row of rows) {
      if (!Number.isInteger(row.cat) || row.cat < 0 || row.cat >= size) throw new Error("Invalid stored cat");
      entries[row.cat] = { first: row.first_met, count: row.encounters, unread: !!row.unread };
    }
    return entries;
  }

  async function meetOnce(username, cat, requestId, session, now) {
    if (!Number.isInteger(cat) || cat < 0 || cat >= size ||
        (requestId !== undefined && !/^[a-f0-9]{32}$/.test(requestId))) throw new Error("Invalid encounter");
    if (!session || session.username.toLowerCase() !== username.toLowerCase()) throw new Error("Invalid session");
    const key = { username: username.toLowerCase(), cat };
    const current = (await client.send(new GetCommand({
      TableName: albumsTable, Key: key, ConsistentRead: true,
    }))).Item;
    if (current && (!Number.isSafeInteger(current.encounters) || current.encounters >= 2147483647)) {
      throw new Error("Encounter count exceeded");
    }
    const version = current?.version ?? 0;
    const item = { ...key, first_met: current?.first_met ?? now, encounters: (current?.encounters ?? 0) + 1,
      unread: current?.unread ?? 1, version: version + 1 };
    const writes = [
      { ConditionCheck: {
        TableName: accountsTable, Key: { username: key.username },
        ConditionExpression: "authVersion = :version",
        ExpressionAttributeValues: { ":version": session.authVersion },
      } },
      { ConditionCheck: {
        TableName: sessionsTable, Key: { token_hash: session.tokenHash },
        ConditionExpression: "username = :username AND authVersion = :version AND expires_at > :now",
        ExpressionAttributeValues: { ":username": key.username, ":version": session.authVersion, ":now": now },
      } },
      { Put: {
        TableName: albumsTable, Item: item,
        ConditionExpression: current ? "#version = :version" : "attribute_not_exists(username)",
        ...(current ? { ExpressionAttributeNames: { "#version": "version" },
          ExpressionAttributeValues: { ":version": version } } : {}),
      } },
    ];
    if (requestId !== undefined) {
      writes.push({ Put: {
        TableName: encountersTable,
        Item: { username: key.username, request_id: requestId, created_at: now,
          expires_at: now + WEEK_MS, ttlExpiresAt: Math.ceil((now + WEEK_MS) / 1000) },
        ConditionExpression: "attribute_not_exists(username) OR expires_at <= :now",
        ExpressionAttributeValues: { ":now": now },
      } });
    }
    try {
      await client.send(new TransactWriteCommand({ TransactItems: writes }));
    } catch (error) {
      if (error.name !== "TransactionCanceledException" || requestId === undefined) throw error;
      const marker = (await client.send(new GetCommand({
        TableName: encountersTable, Key: { username: key.username, request_id: requestId }, ConsistentRead: true,
      }))).Item;
      if (!marker || marker.expires_at <= now) throw error;
      // A duplicate only succeeds if the session is still valid.
      const token = (await client.send(new GetCommand({
        TableName: sessionsTable, Key: { token_hash: session.tokenHash }, ConsistentRead: true,
      }))).Item;
      const account = (await client.send(new GetCommand({
        TableName: accountsTable, Key: { username: key.username }, ConsistentRead: true,
      }))).Item;
      if (!token || token.username !== key.username || token.expires_at <= Date.now() ||
          token.authVersion !== session.authVersion || account?.authVersion !== session.authVersion) throw error;
    }
    return load(username);
  }

  async function meet(username, cat, requestId, session, now = Date.now()) {
    return retry(() => meetOnce(username, cat, requestId, session, now));
  }

  async function markRead(username, cat, session) {
    if (!Number.isInteger(cat) || cat < 0 || cat >= size) throw new Error("Invalid cat");
    if (!session || session.username.toLowerCase() !== username.toLowerCase()) throw new Error("Invalid session");
    const key = { username: username.toLowerCase(), cat };
    return retry(async () => {
      const current = (await client.send(new GetCommand({
        TableName: albumsTable, Key: key, ConsistentRead: true,
      }))).Item;
      if (!current || !current.unread) return load(username);
      const now = Date.now();
      await client.send(new TransactWriteCommand({ TransactItems: [
        { ConditionCheck: {
          TableName: accountsTable, Key: { username: key.username },
          ConditionExpression: "authVersion = :version",
          ExpressionAttributeValues: { ":version": session.authVersion },
        } },
        { ConditionCheck: {
          TableName: sessionsTable, Key: { token_hash: session.tokenHash },
          ConditionExpression: "username = :username AND authVersion = :version AND expires_at > :now",
          ExpressionAttributeValues: { ":username": key.username, ":version": session.authVersion, ":now": now },
        } },
        { Update: {
          TableName: albumsTable, Key: key,
          UpdateExpression: "SET unread = :read, #version = :next",
          ConditionExpression: "#version = :old",
          ExpressionAttributeNames: { "#version": "version" },
          ExpressionAttributeValues: { ":read": 0, ":next": current.version + 1, ":old": current.version },
        } },
      ] }));
      return load(username);
    });
  }

  async function mergeGuest(username, guest, session) {
    if (!importsTable || !Array.isArray(guest) || guest.length !== size) throw new Error("Invalid guest album");
    if (!session || session.username.toLowerCase() !== username.toLowerCase()) throw new Error("Invalid session");
    const rows = [];
    for (const [cat, value] of guest.entries()) {
      if (value === null) continue;
      if (!value || !Number.isSafeInteger(value.first) || value.first < 0 || value.first > 8640000000000000 ||
          !Number.isSafeInteger(value.count) || value.count < 1 || value.count > 2147483647) {
        throw new Error("Invalid guest album entry");
      }
      rows.push([cat, value.first, value.count, Number(value.unread === true)]);
    }
    if (rows.length > 97) throw new Error("Guest album exceeds transaction limit");
    if (!rows.length) return load(username);
    const digest = createHash("sha256").update(JSON.stringify([username, rows.map(row => row.slice(0, 3))])).digest("hex");
    const owner = username.toLowerCase();
    return retry(async () => {
      const current = await Promise.all(rows.map(async ([cat]) => (await client.send(new GetCommand({
        TableName: albumsTable, Key: { username: owner, cat }, ConsistentRead: true,
      }))).Item));
      const now = Date.now();
      const items = [
        { ConditionCheck: { TableName: accountsTable, Key: { username: owner },
          ConditionExpression: "authVersion = :version", ExpressionAttributeValues: { ":version": session.authVersion } } },
        { ConditionCheck: { TableName: sessionsTable, Key: { token_hash: session.tokenHash },
          ConditionExpression: "username = :username AND authVersion = :version AND expires_at > :now",
          ExpressionAttributeValues: { ":username": owner, ":version": session.authVersion, ":now": now } } },
        { Put: { TableName: importsTable, Item: { digest, username: owner, imported_at: now },
          ConditionExpression: "attribute_not_exists(digest)" } },
      ];
      rows.forEach(([cat, first, count, unread], index) => {
        const previous = current[index];
        const total = (previous?.encounters ?? 0) + count;
        if (!Number.isSafeInteger(total) || total > 2147483647) throw new Error("Encounter count exceeded");
        const version = previous?.version ?? 0;
        items.push({ Put: { TableName: albumsTable,
          Item: { username: owner, cat, first_met: previous ? Math.min(previous.first_met, first) : first,
            encounters: total, unread: previous?.unread ?? unread, version: version + 1 },
          ConditionExpression: previous ? "#version = :old" : "attribute_not_exists(username)",
          ...(previous ? { ExpressionAttributeNames: { "#version": "version" },
            ExpressionAttributeValues: { ":old": version } } : {}) } });
      });
      try {
        await client.send(new TransactWriteCommand({ TransactItems: items }));
      } catch (error) {
        if (error.name !== "TransactionCanceledException") throw error;
        const marker = (await client.send(new GetCommand({ TableName: importsTable, Key: { digest }, ConsistentRead: true }))).Item;
        if (!marker || marker.username !== owner) throw error;
        const [token, account] = await Promise.all([
          client.send(new GetCommand({ TableName: sessionsTable, Key: { token_hash: session.tokenHash }, ConsistentRead: true })),
          client.send(new GetCommand({ TableName: accountsTable, Key: { username: owner }, ConsistentRead: true })),
        ]);
        if (!token.Item || token.Item.username !== owner || token.Item.expires_at <= Date.now() ||
            token.Item.authVersion !== session.authVersion || account.Item?.authVersion !== session.authVersion) throw error;
      }
      return load(username);
    });
  }

  return { load, meet, markRead, mergeGuest };
}
