import { GetCommand, ScanCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { retry } from "./client.mjs";

// Reserve non-numeric keys for coordination records in the entries table.
const postKey = id => "POST#" + id;
const commentKey = id => "COMMENT#" + id;

export function createSplitBoard(client, { entriesTable }) {
  if (!entriesTable) throw new Error("Board entries table is required");
  const get = async id => (await client.send(new GetCommand({
    TableName: entriesTable, Key: { id }, ConsistentRead: true,
  }))).Item;
  const publicRecord = item => item && { ...item, id: item.entry_id };

  async function allEntries() {
    const items = [];
    let cursor;
    do {
      const page = await client.send(new ScanCommand({
        TableName: entriesTable, ConsistentRead: true, ExclusiveStartKey: cursor,
      }));
      items.push(...(page.Items ?? []));
      if (items.length > 20000) throw new Error("Board scan budget exceeded");
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    return items.filter(item => item.kind === "post" || item.kind === "comment");
  }

  async function post(id) {
    return publicRecord(await get(postKey(id)));
  }

  async function comments(id) {
    return (await allEntries()).filter(item => item.kind === "comment" && item.parent === id)
      .sort((a, b) => a.entry_id - b.entry_id).map(publicRecord);
  }

  async function list(category, before) {
    return (await allEntries()).filter(item => item.kind === "post" && item.entry_id < before &&
      (!category || item.category === category)).sort((a, b) => b.entry_id - a.entry_id)
      .slice(0, 21).map(publicRecord);
  }

  async function create(entry) {
    return retry(async () => {
      const [sequence, rate, parent] = await Promise.all([
        get("SYSTEM#SEQUENCE"), get("RATE#" + entry.author),
        entry.parent ? get(postKey(entry.parent)) : null,
      ]);
      const recent = (rate?.recent ?? []).filter(time => time > entry.created - 60000);
      if (recent.length >= 20) return { status: 429 };
      if (entry.parent && !parent) return { status: 404 };
      const old = sequence?.next ?? 0;
      if (!Number.isSafeInteger(old) || old >= Number.MAX_SAFE_INTEGER) throw new Error("Board sequence exhausted");
      const id = old + 1;
      const rateVersion = rate?.version ?? 0;
      const record = { ...entry, id: entry.parent ? commentKey(id) : postKey(id), entry_id: id,
        kind: entry.parent ? "comment" : "post", ...(entry.parent ? {} : { replies: 0 }) };
      const items = [
        { Put: { TableName: entriesTable, Item: { id: "SYSTEM#SEQUENCE", next: id },
          ConditionExpression: sequence ? "#next = :old" : "attribute_not_exists(id)",
          ...(sequence ? { ExpressionAttributeNames: { "#next": "next" }, ExpressionAttributeValues: { ":old": old } } : {}) } },
        { Put: { TableName: entriesTable, Item: { id: "RATE#" + entry.author, recent: [...recent, entry.created],
          version: rateVersion + 1, ttlExpiresAt: Math.ceil((entry.created + 60000) / 1000) },
          ConditionExpression: rate ? "#version = :version" : "attribute_not_exists(id)",
          ...(rate ? { ExpressionAttributeNames: { "#version": "version" }, ExpressionAttributeValues: { ":version": rateVersion } } : {}) } },
        { Put: { TableName: entriesTable, Item: record, ConditionExpression: "attribute_not_exists(id)" } },
      ];
      if (entry.parent) {
        items.push({ Update: { TableName: entriesTable, Key: { id: postKey(entry.parent) },
          UpdateExpression: "ADD replies :one", ConditionExpression: "attribute_exists(id) AND kind = :post",
          ExpressionAttributeValues: { ":one": 1, ":post": "post" } } });
      }
      await client.send(new TransactWriteCommand({ TransactItems: items }));
      return { id };
    });
  }

  return { post, comments, list, create };
}
