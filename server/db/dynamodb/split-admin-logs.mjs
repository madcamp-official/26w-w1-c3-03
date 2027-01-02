import { randomUUID } from "node:crypto";
import { TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { conflict, retry } from "./client.mjs";
import { dayMs, ttl } from "./model.mjs";

const newest = (a, b) => (b.sequence ?? b.created_at) - (a.sequence ?? a.created_at) ||
  b.created_at - a.created_at || b.id.localeCompare(a.id);
const byTime = (a, b) => b.created_at - a.created_at || b.id.localeCompare(a.id);
const fields = (item, keys) => Object.fromEntries(keys.map(key => [key, item[key] ?? null]));
const clientFields = ["created_at", "kind", "retry", "build", "browser", "line", "column_no"];
const detailFields = ["operation", "status", "reason", "retries"];
const serverFields = ["created_at", "area", "operation", "code"];

export function createSplitAdminLogs(client, { get, scan }, {
  adminEventsTable, clientErrorsTable, albumErrorDetailsTable, serverEventsTable,
}) {
  async function appendLog(kind, event) {
    if (!["CLIENT", "SERVER"].includes(kind)) throw new Error("Invalid log kind");
    const browser = kind === "CLIENT";
    const TableName = browser ? clientErrorsTable : serverEventsTable;
    if (!TableName || (browser && !albumErrorDetailsTable)) throw new Error("Admin log tables are required");
    const allocation = await client.send(new UpdateCommand({
      TableName, Key: { id: "SYSTEM#SEQUENCE" }, UpdateExpression: "ADD #sequence :one",
      ExpressionAttributeNames: { "#sequence": "sequence" }, ExpressionAttributeValues: { ":one": 1 },
      ReturnValues: "UPDATED_NEW",
    }));
    const sequence = allocation.Attributes.sequence;
    const id = "SLOT#" + String(sequence % (browser ? 5000 : 100)).padStart(4, "0");
    const eventId = randomUUID();
    const expiry = browser ? { ttlExpiresAt: ttl(event.created_at + 7 * dayMs) } : {};
    const items = [{ Put: {
      TableName, Item: { id, sequence, eventId, ...fields(event, browser ? clientFields : serverFields), ...expiry },
      ConditionExpression: "attribute_not_exists(id) OR #sequence < :sequence",
      ExpressionAttributeNames: { "#sequence": "sequence" },
      ExpressionAttributeValues: { ":sequence": sequence },
    } }];
    if (browser) {
      const detailKey = { error_id: id };
      items.push(event.operation == null
        ? { Delete: { TableName: albumErrorDetailsTable, Key: detailKey } }
        : { Put: { TableName: albumErrorDetailsTable, Item: {
          ...detailKey, eventId, ...fields(event, detailFields), ...expiry,
        } } });
    }
    await retry(async () => {
      try {
        await client.send(new TransactWriteCommand({ TransactItems: items, ClientRequestToken: eventId }));
      } catch (error) {
        if (!conflict(error)) throw error;
        const current = await get(TableName, { id });
        if (current?.sequence > sequence || current?.eventId === eventId) return;
        throw error;
      }
    });
  }

  const logs = (table, since) => scan(table, since === undefined ? {
    FilterExpression: "attribute_exists(created_at)",
  } : {
    FilterExpression: "created_at >= :since",
    ExpressionAttributeValues: { ":since": since },
  });

  async function adminErrors(now, all = false) {
    const saved = (await logs(clientErrorsTable, now - 7 * dayMs)).sort(newest);
    const counts = new Map();
    for (const event of saved) {
      if (event.created_at >= now - dayMs) counts.set(event.kind, (counts.get(event.kind) ?? 0) + 1);
    }
    const details = new Map((await scan(albumErrorDetailsTable)).map(item => [item.error_id, item]));
    const errors = (all ? saved : saved.slice(0, 100)).map(event => {
      const detail = details.get(event.id);
      // The two scans may overlap a slot replacement. Never join two different events.
      return { ...fields(event, clientFields), ...fields(detail && detail.eventId === event.eventId ? detail : {}, detailFields) };
    });
    const errorCounts = [...counts].map(([kind, n]) => ({ kind, n })).sort((a, b) => b.n - a.n);
    return { errors, errorCounts };
  }

  return {
    appendLog, adminErrors,
    clientError: event => appendLog("CLIENT", event),
    recordServer: event => appendLog("SERVER", event),
    adminEvents: async (all = false) => (await scan(adminEventsTable, { FilterExpression: "attribute_exists(created_at)" }, all ? undefined : byTime)).sort(byTime)
      .map(item => fields(item, ["created_at", "actor", "action", "target"])),
    serverErrors: async () => (await logs(serverEventsTable)).sort(newest).slice(0, 100)
      .map(item => fields(item, serverFields)),
  };
}
