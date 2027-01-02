import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { test } from "node:test";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, ScanCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { createSplitBoard } from "../db/dynamodb/split-board.mjs";

test("split board edits, deletes and resumes cascades on development DynamoDB", {
  skip: process.env.SPLIT_BOARD_INTEGRATION !== "1", timeout: 180000,
}, async t => {
  const tables = {
    entriesTable: "flowcat-board-entries-dev", reactionsTable: "flowcat-board-reactions-dev",
    replyTargetsTable: "flowcat-board-reply-targets-dev", photosTable: "flowcat-board-photos-dev",
  };
  const { entriesTable, reactionsTable, photosTable, replyTargetsTable } = tables;
  const raw = new DynamoDBClient({ profile: "flowcat", region: "ap-southeast-2" });
  const doc = DynamoDBDocumentClient.from(raw);
  t.after(() => raw.destroy());
  const post = randomInt(2 ** 40, 2 ** 45), comment = post + 1, reply = post + 2;
  const owner = randomUUID(), reader = randomUUID();
  const seeds = [
    [entriesTable, { id: "POST#" + post, entry_id: post, kind: "post", author: owner, category: "질문", replies: 2 }],
    [entriesTable, { id: "COMMENT#" + comment, entry_id: comment, parent: post, kind: "comment", author: reader }],
    [entriesTable, { id: "COMMENT#" + reply, entry_id: reply, parent: post, kind: "comment", author: reader, replyTo: comment }],
    [replyTargetsTable, { id: String(reply), reply_to: comment }],
  ];
  await doc.send(new TransactWriteCommand({ TransactItems: seeds.map(([TableName, Item]) => ({
    Put: { TableName, Item, ConditionExpression: "attribute_not_exists(id)" },
  })) }));
  const keys = [
    ...seeds.map(([table, item]) => [table, { id: item.id }]), [photosTable, { id: String(post) }],
    ...[post, comment, reply].flatMap(id => [
      [entriesTable, { id: "REACTION#" + id + "#" + reader }],
      [reactionsTable, { entry: String(id), author_emoji: reader + "#heart" }],
    ]),
  ];
  const read = async (TableName, Key) => (await doc.send(new GetCommand({ TableName, Key, ConsistentRead: true }))).Item;
  try {
    const board = createSplitBoard(doc, tables);
    const change = (action, extra = {}) => board.change({ action, id: post, owner, ...extra });
    const edit = photo => change("edit", { category: "잡담", body: "test", title: "edit", photo });
    assert.deepEqual(await change("delete", { owner: reader }), { status: 403 });
    assert.deepEqual(await change("edit", { commentId: comment }), { status: 403 });
    assert.deepEqual(await edit("image"), { category: "질문" });
    await edit(undefined);
    assert.equal((await board.post(post)).photo, "image");
    await edit(null);
    assert.equal(await read(photosTable, { id: String(post) }), undefined);
    await edit("image2");
    await change("edit", { commentId: comment, owner: reader, body: "modified" });
    assert.equal((await read(entriesTable, { id: "COMMENT#" + comment })).body, "modified");
    const reaction = entry => ({ entry, post, author: reader, emoji: "heart", on: true, limit: 3 });
    for (const entry of [post, comment]) await board.react(reaction(entry));

    // Lose the cleanup request after dependencies were removed, before the root disappears.
    function interruptFinalDelete(key) {
      return createSplitBoard({ async send(cmd) {
        if (cmd instanceof TransactWriteCommand && cmd.input.TransactItems.some(op =>
          op.Delete?.TableName === entriesTable && op.Delete.Key.id === key)) throw new Error("interrupted cleanup");
        return doc.send(cmd);
      } }, tables);
    }
    const deleteComment = { action: "delete", id: post, commentId: comment, owner: reader };
    await assert.rejects(interruptFinalDelete("COMMENT#" + comment).change(deleteComment), /interrupted cleanup/);
    assert.equal((await board.post(post)).replies, 1);
    assert.deepEqual(await board.react(reaction(comment)), { status: 404 });
    assert.deepEqual(await board.create({ parent: post, replyTo: comment, author: reader, created: Date.now() }), { status: 404 });
    await board.change(deleteComment);
    assert.equal((await board.post(post)).replies, 1);
    assert.deepEqual((await board.comments(post)).map(row => [row.id, row.replyTo]), [[reply, comment]]);
    assert.equal((await read(replyTargetsTable, { id: String(reply) })).reply_to, comment);

    // The reaction already read a live post and comment. Mark the post before its write reaches DynamoDB.
    let raced = false;
    const racing = createSplitBoard({ async send(cmd) {
      if (!raced && cmd instanceof TransactWriteCommand) {
        raced = true;
        // Stop before cleaning dependencies so the comment is still physically present.
        const interrupted = createSplitBoard({ async send(inner) {
          if (inner instanceof ScanCommand) throw new Error("interrupted cleanup");
          return doc.send(inner);
        } }, tables);
        await assert.rejects(interrupted.change({ action: "delete", id: post, owner }), /interrupted cleanup/);
      }
      return doc.send(cmd);
    } }, tables);
    assert.deepEqual(await racing.react(reaction(reply)), { status: 404 });
    assert.ok(raced);
    assert.equal(await board.post(post), undefined);
    assert.deepEqual(await change("edit", { commentId: reply, owner: reader, body: "late" }), { status: 404 });
    await assert.rejects(interruptFinalDelete("POST#" + post).change({ action: "delete", id: post, owner }), /interrupted cleanup/);
    await change("delete");
    assert.deepEqual(await change("delete"), { status: 404 });
    for (const [table, key] of keys) assert.equal(await read(table, key), undefined);
  } finally {
    await doc.send(new TransactWriteCommand({ TransactItems: keys.map(([TableName, Key]) => ({
      Delete: { TableName, Key },
    })) }));
  }
});
