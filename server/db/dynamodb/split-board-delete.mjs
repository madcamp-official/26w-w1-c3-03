import { randomUUID } from "node:crypto";
import { ScanCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { moderationEvent } from "../../moderation.mjs";
import { retry } from "./client.mjs";
import { adminChecks } from "./split-administrators.mjs";

const drop = (TableName, Key) => ({ Delete: { TableName, Key } });

export function createBoardDeletion(client, tables, get) {
  const { entriesTable, reactionsTable, photosTable, replyTargetsTable, adminEventsTable } = tables;
  const write = items => retry(() => client.send(new TransactWriteCommand({ TransactItems: items })));

  async function* scan(input) {
    let cursor;
    do {
      const page = await client.send(new ScanCommand({
        ...input, ConsistentRead: true, ExclusiveStartKey: cursor,
      }));
      yield* page.Items ?? [];
      cursor = page.LastEvaluatedKey;
    } while (cursor);
  }

  // IDs are never reused. Once marked, all writers check the target and its post.
  // Finish dependent rows before removing the entries that identify them on retry.
  async function cleanup(id, commentId) {
    const children = [];
    if (!commentId) {
      for await (const child of scan({
        TableName: entriesTable, ProjectionExpression: "entry_id",
        FilterExpression: "#parent = :post AND kind = :comment",
        ExpressionAttributeNames: { "#parent": "parent" },
        ExpressionAttributeValues: { ":post": id, ":comment": "comment" },
      })) children.push(child.entry_id);
    }
    const targets = new Set(commentId ? [commentId] : [id, ...children]);
    let batch = [];
    async function queue(op) {
      batch.push(op);
      if (batch.length === 100) {
        await write(batch);
        batch = [];
      }
    }
    for await (const key of scan({
      TableName: reactionsTable, ProjectionExpression: "#entry, author_emoji",
      FilterExpression: commentId ? "#entry = :value" : "post_id = :value",
      ExpressionAttributeNames: { "#entry": "entry" },
      ExpressionAttributeValues: { ":value": commentId ? String(commentId) : id },
    })) await queue(drop(reactionsTable, key));

    // Older markers (including empty emoji sets) only identify the entry in their key.
    for await (const key of scan({
      TableName: entriesTable, ProjectionExpression: "id", FilterExpression: "begins_with(id, :prefix)",
      ExpressionAttributeValues: { ":prefix": "REACTION#" + (commentId ? commentId + "#" : "") },
    })) {
      if (targets.has(Number(key.id.split("#")[1]))) await queue(drop(entriesTable, key));
    }
    if (batch.length) await write(batch);
    // Keep the reply's link when only its target comment is deleted.
    for (let offset = 0; offset < children.length; offset += 50) {
      await write(children.slice(offset, offset + 50).flatMap(child => [
        drop(replyTargetsTable, { id: String(child) }), drop(entriesTable, { id: "COMMENT#" + child }),
      ]));
    }
    const root = commentId ? "COMMENT#" + commentId : "POST#" + id;
    await write([
      drop(commentId ? replyTargetsTable : photosTable, { id: String(commentId ?? id) }),
      drop(entriesTable, { id: root }),
    ]);
  }

  return async function remove({ id, commentId, owner, admin }) {
    if (!reactionsTable || !replyTargetsTable || !photosTable) throw new Error("Board deletion tables are required");
    const postKey = "POST#" + id;
    const key = commentId ? "COMMENT#" + commentId : postKey;
    const result = await retry(async () => {
      const post = await get(postKey);
      if (!post || (commentId && post.deleting)) return { status: 404 };
      const target = commentId ? await get(key) : post;
      if (!target || (commentId && target.parent !== id)) return { status: 404 };
      const moderating = target.author !== owner;
      if (moderating && !admin) return { status: 403 };
      if (target.deleting) return { category: target.deletingCategory };

      const mark = {
        TableName: entriesTable, Key: { id: key },
        ConditionExpression: "attribute_not_exists(deleting) AND #author = :owner",
        UpdateExpression: "SET deleting = :yes, deletingCategory = :category",
        ExpressionAttributeNames: { "#author": "author" },
        ExpressionAttributeValues: { ":owner": target.author, ":yes": true, ":category": post.category },
      };
      const items = [{ Update: mark }];
      if (commentId) {
        items.push({ Update: {
          TableName: entriesTable, Key: { id: postKey }, UpdateExpression: "ADD replies :minus",
          ConditionExpression: "attribute_not_exists(deleting) AND #category = :category AND replies > :zero",
          ExpressionAttributeNames: { "#category": "category" },
          ExpressionAttributeValues: { ":minus": -1, ":category": post.category, ":zero": 0 },
        } });
      } else {
        mark.ExpressionAttributeNames["#category"] = "category";
        mark.ConditionExpression += " AND #category = :category";
      }
      // The mark, the audit record and the permission checks commit together, so a resumed cleanup logs nothing twice.
      if (moderating) {
        if (!adminEventsTable) throw new Error("Admin events table is required");
        items.push({ Put: { TableName: adminEventsTable, Item: { id: randomUUID(), created_at: Date.now(),
          ...moderationEvent(admin.username, id, commentId) }, ConditionExpression: "attribute_not_exists(id)" } },
        ...Object.values(adminChecks(tables, admin.username, admin)));
      }
      await client.send(new TransactWriteCommand({ TransactItems: items }));
      return { category: post.category };
    });
    if (!result.status) await cleanup(id, commentId);
    return result;
  };
}
