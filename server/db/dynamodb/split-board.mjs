import { GetCommand, ScanCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { createBoardDeletion } from "./split-board-delete.mjs";
import { retry } from "./client.mjs";

// Reserve non-numeric keys for coordination records in the entries table.
const postKey = id => "POST#" + id;
const commentKey = id => "COMMENT#" + id;

export function createSplitBoard(client, { entriesTable, reactionsTable, photosTable, replyTargetsTable }) {
  if (!entriesTable) throw new Error("Board entries table is required");
  const get = async id => (await client.send(new GetCommand({
    TableName: entriesTable, Key: { id }, ConsistentRead: true,
  }))).Item;
  const tables = { entriesTable, reactionsTable, photosTable, replyTargetsTable };
  const remove = createBoardDeletion(client, tables, get);
  const live = "attribute_exists(id) AND attribute_not_exists(deleting)";
  function postCheck(id, category) {
    const check = { TableName: entriesTable, Key: { id: postKey(id) }, ConditionExpression: live };
    if (category !== undefined) Object.assign(check, {
      ConditionExpression: live + " AND #category = :previous",
      ExpressionAttributeNames: { "#category": "category" },
      ExpressionAttributeValues: { ":previous": category },
    });
    return { ConditionCheck: check };
  }
  const publicRecord = item => item && { ...item, id: item.entry_id,
    reactions: Object.fromEntries(Object.entries(item).filter(([key]) => key.startsWith("reaction_"))
      .map(([key, count]) => [key.slice("reaction_".length), count])) };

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
    return items.filter(item => !item.deleting && (item.kind === "post" || item.kind === "comment"));
  }

  async function post(id) {
    const item = await get(postKey(id));
    if (item?.deleting) return undefined;
    const record = publicRecord(item);
    if (!record || !record.hasPhoto) return record;
    if (!photosTable) throw new Error("Photos table is required");
    const photo = (await client.send(new GetCommand({
      TableName: photosTable, Key: { id: String(id) }, ConsistentRead: true,
    }))).Item;
    return { ...record, photo: photo?.photo };
  }

  async function comments(id) {
    const entries = await allEntries();
    if (!entries.some(item => item.id === postKey(id))) return [];
    return entries.filter(item => item.kind === "comment" && item.parent === id)
      .sort((a, b) => a.entry_id - b.entry_id).map(publicRecord);
  }

  async function list(category, before) {
    return (await allEntries()).filter(item => item.kind === "post" && item.entry_id < before &&
      (!category || item.category === category)).sort((a, b) => b.entry_id - a.entry_id)
      .slice(0, 21).map(publicRecord);
  }

  async function reacted(post, author) {
    if (!reactionsTable) throw new Error("Reactions table is required");
    const reactions = [];
    let cursor;
    do {
      const page = await client.send(new ScanCommand({
        TableName: reactionsTable, ConsistentRead: true, ExclusiveStartKey: cursor,
      }));
      reactions.push(...(page.Items ?? []));
      if (reactions.length > 20000) throw new Error("Reaction scan budget exceeded");
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    const grouped = {};
    for (const row of reactions) {
      if (row.post_id !== post || row.author !== author) continue;
      (grouped[row.entry_id] ??= []).push(row.emoji);
    }
    return grouped;
  }

  async function react({ post: postId, entry, author, emoji, on, limit }) {
    if (!reactionsTable) throw new Error("Reactions table is required");
    return retry(async () => {
      const targetKey = entry === postId ? postKey(entry) : commentKey(entry);
      const markerKey = "REACTION#" + entry + "#" + author;
      const [target, marker, parent] = await Promise.all([
        get(targetKey), get(markerKey), entry === postId ? null : get(postKey(postId)),
      ]);
      if (!target || target.deleting || (entry !== postId && (!parent || parent.deleting || target.parent !== postId))) return { status: 404 };
      const mine = marker?.emojis ?? [];
      const reactions = publicRecord(target).reactions;
      if (mine.includes(emoji) === on) return { reactions, mine };
      if (on && mine.length >= limit) return { status: 409 };
      const next = on ? [...mine, emoji] : mine.filter(value => value !== emoji);
      const count = (reactions[emoji] ?? 0) + (on ? 1 : -1);
      if (count < 0) throw new Error("Invalid reaction count");
      const version = marker?.version ?? 0;
      const key = { entry: String(entry), author_emoji: author + "#" + emoji };
      const reaction = on
        ? { Put: { TableName: reactionsTable, Item: { ...key, entry_id: entry, post_id: postId, author, emoji },
            ConditionExpression: "attribute_not_exists(entry)" } }
        : { Delete: { TableName: reactionsTable, Key: key, ConditionExpression: "attribute_exists(entry)" } };
      await client.send(new TransactWriteCommand({ TransactItems: [
        { Put: { TableName: entriesTable, Item: { id: markerKey, emojis: next, version: version + 1 },
          ConditionExpression: marker ? "#version = :version" : "attribute_not_exists(id)",
          ...(marker ? { ExpressionAttributeNames: { "#version": "version" },
            ExpressionAttributeValues: { ":version": version } } : {}) } },
        { Update: { TableName: entriesTable, Key: { id: targetKey },
          UpdateExpression: "ADD #count :change", ConditionExpression: live,
          ExpressionAttributeNames: { "#count": "reaction_" + emoji },
          ExpressionAttributeValues: { ":change": on ? 1 : -1 } } },
        reaction,
        ...(entry === postId ? [] : [postCheck(postId)]),
      ] }));
      return { reactions: { ...reactions, [emoji]: count }, mine: next };
    });
  }

  async function edit({ id, commentId, owner, title, body, category, photo }) {
    return retry(async () => {
      const post = await get(postKey(id));
      if (!post || post.deleting) return { status: 404 };
      const key = commentId ? commentKey(commentId) : postKey(id);
      const target = commentId ? await get(key) : post;
      if (!target || target.deleting || (commentId && target.parent !== id)) return { status: 404 };
      if (target.author !== owner) return { status: 403 };
      const names = { "#author": "author", "#body": "body" };
      const values = { ":owner": owner, ":body": body };
      let condition = live + " AND #author = :owner";
      let expression = "SET #body = :body";
      if (!commentId) {
        condition += " AND #category = :previous";
        values[":previous"] = post.category;
        names["#title"] = "title";
        names["#category"] = "category";
        values[":title"] = title;
        values[":category"] = category;
        expression += ", #title = :title, #category = :category";
        if (photo !== undefined) {
          if (!photosTable) throw new Error("Photos table is required");
          names["#hasPhoto"] = "hasPhoto";
          values[":hasPhoto"] = !!photo;
          expression += ", #hasPhoto = :hasPhoto";
        }
      }
      const items = [{ Update: { TableName: entriesTable, Key: { id: key },
        UpdateExpression: expression, ConditionExpression: condition,
        ExpressionAttributeNames: names, ExpressionAttributeValues: values } }];
      if (commentId) items.push(postCheck(id, post.category));
      if (!commentId && photo !== undefined) {
        if (photo === null) items.push({ Delete: { TableName: photosTable, Key: { id: String(id) } } });
        else items.push({ Put: { TableName: photosTable, Item: { id: String(id), photo } } });
      }
      await client.send(new TransactWriteCommand({ TransactItems: items }));
      return { category: post.category };
    });
  }


  async function create({ photo, ...entry }) {
    return retry(async () => {
      const [sequence, rate, parent] = await Promise.all([
        get("SYSTEM#SEQUENCE"), get("RATE#" + entry.author),
        entry.parent ? get(postKey(entry.parent)) : null,
      ]);
      const recent = (rate?.recent ?? []).filter(time => time > entry.created - 60000);
      if (recent.length >= 20) return { status: 429 };
      if (entry.parent && (!parent || parent.deleting)) return { status: 404 };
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
        if (entry.replyTo) {
          if (!replyTargetsTable) throw new Error("Reply targets table is required");
          const target = await get(commentKey(entry.replyTo));
          if (!target || target.deleting || target.parent !== entry.parent || target.replyTo) return { status: 404 };
          items.push({ ConditionCheck: { TableName: entriesTable, Key: { id: commentKey(entry.replyTo) },
            ConditionExpression: live + " AND #parent = :parent AND attribute_not_exists(replyTo)",
            ExpressionAttributeNames: { "#parent": "parent" },
            ExpressionAttributeValues: { ":parent": entry.parent } } });
          items.push({ Put: { TableName: replyTargetsTable, Item: { id: String(id), reply_to: entry.replyTo },
            ConditionExpression: "attribute_not_exists(id)" } });
        }
        items.push({ Update: { TableName: entriesTable, Key: { id: postKey(entry.parent) },
          UpdateExpression: "ADD replies :one", ConditionExpression: live + " AND kind = :post",
          ExpressionAttributeValues: { ":one": 1, ":post": "post" } } });
      } else if (photo) {
        if (!photosTable) throw new Error("Photos table is required");
        record.hasPhoto = true;
        items.push({ Put: { TableName: photosTable, Item: { id: String(id), photo },
          ConditionExpression: "attribute_not_exists(id)" } });
      }
      await client.send(new TransactWriteCommand({ TransactItems: items }));
      return { id };
    });
  }

  function change(request) {
    if (request.action === "edit") return edit(request);
    if (request.action === "delete") return remove(request);
    throw new Error("Unsupported board change");
  }

  return { post, comments, list, create, reacted, react, edit, change };
}
