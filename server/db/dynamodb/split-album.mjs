import { GetCommand, QueryCommand, TransactGetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { createHash } from "node:crypto";
import { dayMs, retry, ttl } from "./client.mjs";

export function createSplitAlbum(client, { albumsTable, encountersTable, accountsTable, sessionsTable, importsTable, size }) {
  const names = [albumsTable, encountersTable, accountsTable, sessionsTable];
  if (!names.every(Boolean) || new Set(names).size !== names.length || !Number.isSafeInteger(size) || size < 1) {
    throw new Error("Invalid album configuration");
  }

  const validCat = cat => Number.isInteger(cat) && cat >= 0 && cat < size;
  const validRequest = id => typeof id === "string" && /^[a-f0-9]{32}$/.test(id);
  const get = async (TableName, Key) => (await client.send(new GetCommand({ TableName, Key, ConsistentRead: true }))).Item;

  async function load(username) {
    const entries = Array(size).fill(null);
    let cursor;
    do {
      const result = await client.send(new QueryCommand({
        TableName: albumsTable, KeyConditionExpression: "username = :username",
        ExpressionAttributeValues: { ":username": username.toLowerCase() },
        ConsistentRead: true, ExclusiveStartKey: cursor,
      }));
      for (const row of result.Items ?? []) {
        if (!validCat(row.cat)) throw new Error("Invalid stored cat");
        entries[row.cat] = { first: row.first_met, count: row.encounters, unread: !!row.unread };
      }
      cursor = result.LastEvaluatedKey;
    } while (cursor);
    return entries;
  }

  function authKeys(username, session) {
    if (session?.username?.toLowerCase() !== username) throw new Error("Invalid session");
    return [
      { TableName: accountsTable, Key: { username } },
      { TableName: sessionsTable, Key: { token_hash: session.tokenHash } },
    ];
  }

  function write(username, session, items) {
    const [account, token] = authKeys(username, session);
    const version = { ":version": session.authVersion };
    return client.send(new TransactWriteCommand({ TransactItems: [
      { ConditionCheck: { ...account, ConditionExpression: "authVersion = :version",
        ExpressionAttributeValues: version } },
      { ConditionCheck: { ...token, ConditionExpression: "username = :owner AND authVersion = :version AND expires_at > :now",
        ExpressionAttributeValues: { ...version, ":owner": username, ":now": Date.now() } } },
      ...items,
    ] }));
  }

  async function authenticatedLoad(username, session) {
    const keys = authKeys(username, session);
    const { Responses } = await client.send(new TransactGetCommand({ TransactItems: keys.map(Get => ({ Get })) }));
    const [account, token] = Responses.map(result => result.Item);
    if (account?.authVersion !== session.authVersion || token?.authVersion !== session.authVersion ||
        token?.username !== username || token.expires_at <= Date.now()) throw new Error("Invalid session");
    return load(username);
  }

  function add(key, current, first, count, unread) {
    const total = (current?.encounters ?? 0) + count;
    if (!Number.isSafeInteger(total)) throw new Error("Encounter count exceeded");
    const version = current?.version ?? 0;
    return { Put: { TableName: albumsTable, Item: {
      ...key, first_met: Math.min(current?.first_met ?? first, first), encounters: total,
      unread: current?.unread ?? unread, version: version + 1,
    }, ConditionExpression: current ? "#version = :old" : "attribute_not_exists(username)",
      ...(current && { ExpressionAttributeNames: { "#version": "version" }, ExpressionAttributeValues: { ":old": version } }),
    } };
  }

  async function meet(username, cat, requestId, session, now = Date.now()) {
    if (!validCat(cat) || (requestId !== undefined && !validRequest(requestId))) return null;
    const owner = username.toLowerCase(), key = { username: owner, cat };
    const marker = { username: owner, request_id: requestId };
    return retry(async () => {
      if (requestId !== undefined && (await get(encountersTable, marker))?.expires_at > now) {
        return authenticatedLoad(owner, session);
      }
      const current = await get(albumsTable, key);
      const items = [add(key, current, now, 1, 1)];
      if (requestId !== undefined) items.push({ Put: {
        TableName: encountersTable, Item: { ...marker, created_at: now,
          expires_at: now + 7 * dayMs, ttlExpiresAt: ttl(now + 7 * dayMs) },
        ConditionExpression: "attribute_not_exists(username) OR expires_at <= :now",
        ExpressionAttributeValues: { ":now": now },
      } });
      await write(owner, session, items);
      return load(owner);
    });
  }

  async function markRead(username, cat, session) {
    if (!validCat(cat)) return null;
    const owner = username.toLowerCase(), key = { username: owner, cat };
    return retry(async () => {
      const current = await get(albumsTable, key);
      if (!current?.unread) return authenticatedLoad(owner, session);
      await write(owner, session, [{ Update: { TableName: albumsTable, Key: key,
        UpdateExpression: "SET unread = :read, #version = :next", ConditionExpression: "#version = :old",
        ExpressionAttributeNames: { "#version": "version" },
        ExpressionAttributeValues: { ":read": 0, ":next": current.version + 1, ":old": current.version },
      } }]);
      return load(owner);
    });
  }

  async function mergeGuest(username, guest, session) {
    if (!Array.isArray(guest) || guest.length !== size) return null;
    const rows = [];
    for (const [cat, value] of guest.entries()) {
      if (value === null) continue;
      if (!Number.isSafeInteger(value?.first) || value.first < 0 || value.first > 8640000000000000 ||
          !Number.isSafeInteger(value.count) || value.count < 1 || value.count > 2147483647) return null;
      rows.push([cat, value.first, value.count, Number(value.unread === true)]);
    }
    const owner = username.toLowerCase();
    if (!rows.length) return retry(() => authenticatedLoad(owner, session));
    if (!importsTable || rows.length > 97) throw new Error("Cannot store guest album in one transaction");
    // Preserve the legacy digest so re-importing a migrated album does not add encounters twice.
    const digest = createHash("sha256").update(JSON.stringify([username, rows.map(row => row.slice(0, 3))])).digest("hex");
    return retry(async () => {
      const marker = await get(importsTable, { digest });
      if (marker?.username === owner) return authenticatedLoad(owner, session);
      if (marker) throw new Error("Album import ownership mismatch");
      const items = await Promise.all(rows.map(async ([cat, first, count, unread]) => {
        const key = { username: owner, cat };
        return add(key, await get(albumsTable, key), first, count, unread);
      }));
      await write(owner, session, [{ Put: { TableName: importsTable,
        Item: { digest, username: owner, imported_at: Date.now() }, ConditionExpression: "attribute_not_exists(digest)",
      } }, ...items]);
      return load(owner);
    });
  }

  function syncAlbum(username, { action, cat, guest, requestId }, session) {
    if (action === "load") return mergeGuest(username, guest, session);
    if (action === "meet") return meet(username, cat, requestId, session);
    if (action === "read") return markRead(username, cat, session);
    return null;
  }

  return { syncAlbum, load, meet, markRead, mergeGuest };
}
