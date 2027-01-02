import { randomUUID } from "node:crypto";
import { GetCommand, ScanCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { retry } from "./client.mjs";
import { memberPage } from "./admin.mjs";
import { adminChecks } from "./split-administrators.mjs";
import { createSplitAdminLogs } from "./split-admin-logs.mjs";
import { createSplitReport } from "./split-admin-report.mjs";

// Authorization, session invalidation and the audit record commit together.
export function createSplitAdmin(client, tables) {
  const { accountsTable, sessionsTable, administratorsTable, adminEventsTable, activityTable } = tables;
  if (!accountsTable || !sessionsTable || !administratorsTable || !adminEventsTable) {
    throw new Error("Admin tables are required");
  }
  const get = async (TableName, Key) => (await client.send(new GetCommand({
    TableName, Key, ConsistentRead: true,
  }))).Item;

  async function scan(TableName, options = {}, newest) {
    if (!TableName) throw new Error("Admin table is required");
    const items = [];
    let cursor;
    do {
      const page = await client.send(new ScanCommand({ TableName, ConsistentRead: true,
        ExclusiveStartKey: cursor, ...options }));
      items.push(...(page.Items ?? []));
      if (newest) { items.sort(newest); items.length = Math.min(items.length, 50); }
      else if (items.length > 20000) throw new Error("Admin scan budget exceeded");
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    return items;
  }

  async function adminMembers(now) {
    const [accounts, administrators, activities, sessions] = await Promise.all([
      scan(accountsTable, { ProjectionExpression: "username, displayUsername, authVersion" }),
      scan(administratorsTable, { ProjectionExpression: "username" }), scan(activityTable),
      scan(sessionsTable, { ProjectionExpression: "username, authVersion, expires_at", FilterExpression: "expires_at > :now",
        ExpressionAttributeValues: { ":now": now } }),
    ]);
    const versions = new Map(accounts.map(account => [account.username, account.authVersion]));
    const counts = new Map();
    for (const session of sessions) {
      if (versions.get(session.username) === session.authVersion && session.expires_at > now) {
        counts.set(session.username, (counts.get(session.username) ?? 0) + 1);
      }
    }
    const admins = new Set(administrators.map(item => item.username));
    const activity = new Map(activities.map(item => [item.username, item]));
    return accounts.map(account => ({
      username: account.displayUsername,
      admin: Number(admins.has(account.username)),
      registered_at: activity.get(account.username)?.registered_at ?? null,
      last_login: activity.get(account.username)?.last_login ?? null,
      sessions: counts.get(account.username) ?? 0,
    }));
  }

  async function sessionCount(username, version) {
    let cursor, count = 0;
    do {
      const page = await client.send(new ScanCommand({
        TableName: sessionsTable, ConsistentRead: true, ExclusiveStartKey: cursor,
        FilterExpression: "username = :username AND authVersion = :version",
        ExpressionAttributeValues: { ":username": username, ":version": version },
        Select: "COUNT",
      }));
      count += page.Count ?? 0;
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    return count;
  }

  async function updateAdmin(actor, action, target, salt, key, session) {
    if (!["grant", "demote", "revoke", "password"].includes(action)) throw new Error("Invalid administrator action");
    const username = target.toLowerCase();
    const actorKey = actor.toLowerCase();
    if (action === "password" && actor.toLowerCase() !== username) throw new Error("Invalid password target");
    if (session && ["grant", "revoke"].includes(action) && actorKey === username) throw new Error("Invalid administrator actor");
    return retry(async () => {
      const [profile, admin] = await Promise.all([
        get(accountsTable, { username }), get(administratorsTable, { username }),
      ]);
      if (!profile || (action === "revoke" && admin)) throw new Error("Invalid administrator target");
      if (["grant", "demote"].includes(action) && !!admin === (action === "grant")) return { removed: 0 };
      const removed = await sessionCount(username, profile.authVersion);
      const values = { ":old": profile.authVersion, ":set": profile.sessionSetVersion, ":one": 1 };
      let update = "ADD authVersion :one";
      if (action === "password") {
        update = "SET salt = :salt, password_hash = :hash ADD authVersion :one, passwordVersion :one";
        Object.assign(values, { ":salt": salt, ":hash": key });
      }
      const eventId = randomUUID();
      const items = [
        { Update: { TableName: accountsTable, Key: { username }, UpdateExpression: update,
          ConditionExpression: "attribute_exists(username) AND authVersion = :old AND sessionSetVersion = :set",
          ExpressionAttributeValues: values } },
        { Put: { TableName: adminEventsTable, Item: { id: eventId, created_at: Date.now(), actor, action,
          target: profile.displayUsername }, ConditionExpression: "attribute_not_exists(id)" } },
      ];
      if (action === "grant") items.push({ Put: { TableName: administratorsTable, Item: { username },
        ConditionExpression: "attribute_not_exists(username)" } });
      if (action === "demote") items.push({ Delete: { TableName: administratorsTable, Key: { username },
        ConditionExpression: "attribute_exists(username)" } });
      if (action === "revoke") items.push({ ConditionCheck: { TableName: administratorsTable, Key: { username },
        ConditionExpression: "attribute_not_exists(username)" } });
      if (session) {
        const checks = adminChecks(tables, actor, session);
        if (actorKey !== username) items.push(checks.account);
        else {
          items[0].Update.ConditionExpression += " AND authVersion = :actorVersion";
          values[":actorVersion"] = session.authVersion;
        }
        if (actorKey !== username || !["grant", "demote"].includes(action)) items.push(checks.role);
        items.push(checks.login);
      }
      await client.send(new TransactWriteCommand({ TransactItems: items, ClientRequestToken: eventId }));
      return { removed };
    });
  }
  const logs = createSplitAdminLogs(client, { get, scan }, tables);
  async function archive() {
    const [rooms, participants] = await Promise.all([
      scan(tables.roomsTable, { FilterExpression:"attribute_exists(started_at)",
        ProjectionExpression:"id, started_at, ended_at, message_count" }),
      scan(tables.participantsTable, { ProjectionExpression:"room_id, nickname" }),
    ]);
    const names = new Map();
    for (const p of participants) {
      if (!names.has(p.room_id)) names.set(p.room_id, []);
      names.get(p.room_id).push(p.nickname);
    }
    return rooms.sort((a,b) => b.started_at - a.started_at || b.id.localeCompare(a.id))
      .map(r => ({id:r.id, started_at:r.started_at, ended_at:r.ended_at,
        names:names.get(r.id)?.join(" · "), messages:r.message_count ?? 0}));
  }

  return { archive, updateAdmin, adminMembers, memberPage, report: createSplitReport(scan, tables), ...logs,
    async healthSnapshot() { return { dbBytes: null, storageType: "dynamodb", failures: await logs.serverErrors() }; },
  };
}
