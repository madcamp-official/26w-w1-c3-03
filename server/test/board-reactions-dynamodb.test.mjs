import { test } from "node:test";
import assert from "node:assert/strict";
import { createDynamoClient } from "../db/dynamodb/client.mjs";
import { createBoard } from "../db/dynamodb/board.mjs";
import { boardId, boardPK, boardRecord } from "../db/dynamodb/board-model.mjs";
import { accountKey, sessionKey } from "../db/dynamodb/model.mjs";

// AWS 없이 이모지 저장에 쓰는 조건식만 흉내 내는 가짜 클라이언트.
function fakeBoard(comments = 1) {
  const items = new Map();
  const id = key => key.PK + "|" + key.SK;
  // AND로 이은 존재 여부, 같음, 초과 조건만 지원한다.
  function allowed({ ConditionExpression: condition, ExpressionAttributeValues: values, ExpressionAttributeNames: names }, old) {
    return !condition || condition.split(" AND ").every(clause => {
      if (clause === "attribute_not_exists(PK)") return !old;
      if (clause === "attribute_exists(PK)") return !!old;
      const [, name, operator, value] = clause.match(/^([#\w]+)([=>])(:\w+)$/);
      const actual = old?.[names?.[name] ?? name];
      return operator === "=" ? actual === values[value] : actual > values[value];
    });
  }
  const client = { async send({ input }) {
    await new Promise(resolve => setImmediate(resolve));
    if (input.Key) return { Item: structuredClone(items.get(id(input.Key))) };
    if (input.KeyConditionExpression) {
      const { ":pk": pk, ":prefix": prefix } = input.ExpressionAttributeValues;
      return { Items: structuredClone([...items.values()].filter(x => x.PK === pk && x.SK.startsWith(prefix))) };
    }
    assert.ok(input.TransactItems.length <= 100);
    const ops = input.TransactItems.map(op => op.Put ?? op.Update ?? op.Delete ?? op.ConditionCheck);
    if (!ops.every(op => allowed(op, items.get(id(op.Key ?? op.Item))))) {
      throw Object.assign(new Error(), { name: "TransactionCanceledException", CancellationReasons: [{ Code: "ConditionalCheckFailed" }] });
    }
    for (const op of ops.filter((_, i) => !input.TransactItems[i].ConditionCheck)) {
      if (op.Item) { items.set(id(op.Item), op.Item); continue; }
      if (!op.UpdateExpression) { items.delete(id(op.Key)); continue; }
      const [, field, change] = op.UpdateExpression.match(/^ADD ([#\w]+) (:\w+)$/);
      const item = items.get(id(op.Key)), name = op.ExpressionAttributeNames?.[field] ?? field;
      item[name] = (item[name] ?? 0) + op.ExpressionAttributeValues[change];
    }
  } };
  const db = createDynamoClient({ tableName: "fake-dev", region: "ap-southeast-2", client, rawClient: { destroy() {} } });
  const entry = { category: null, title: null, body: "글", author: "writer", cat: 0, created: 1 };
  for (const [SK, ids] of [["META", { id: 1, parent: null }],
    ...Array.from({ length: comments }, (_, i) => ["COMMENT#" + boardId(i + 2), { id: i + 2, parent: 1 }])]) {
    const item = { PK: boardPK(1), SK, ...boardRecord({ ...entry, ...ids }, comments) };
    items.set(id(item), item);
  }
  return { board: createBoard(db), items };
}

test("DynamoDB 이모지: 동시 요청에도 개수와 한 사람당 제한을 지킨다", async () => {
  const { board } = fakeBoard();
  const react = (emoji, on = true, author = "me", entry = 1) => board.react({ post: 1, entry, author, emoji, on, limit: 5 });
  assert.deepEqual((await board.post(1)).reactions, {});
  assert.deepEqual(await react("heart"), { reactions: { heart: 1 }, mine: ["heart"] });
  await react("heart");
  await react("heart", true, "other");
  for (const emoji of ["laugh", "sad", "ok"]) await react(emoji);
  const last = await Promise.all([react("no"), react("zzz")]);
  assert.equal(last.filter(x => x.status === 409).length, 1);
  await react("heart", false);
  await react("heart", true, "me", 2);
  const { reactions } = await board.post(1);
  assert.equal(reactions.heart, 1);
  assert.equal((reactions.no ?? 0) + (reactions.zzz ?? 0), 1);
  const comments = await board.comments(1);
  assert.deepEqual(comments.map(x => x.reactions), [{ heart: 1 }]);
  const mine = await board.reacted(1, "me");
  assert.equal(mine[1].length, 4);
  assert.deepEqual(mine[2], ["heart"]);
  assert.equal((await react("heart", true, "me", 9)).status, 404);
});

test("DynamoDB 이모지: 글이나 댓글을 지우면 달린 이모지도 모두 지운다", async () => {
  const { board, items } = fakeBoard();
  const react = (entry, author) => board.react({ post: 1, entry, author, emoji: "heart", on: true, limit: 5 });
  const left = entry => [...items.values()].filter(x => x.entityType === "BOARD_REACTION" && x.entry === entry).length;
  const remove = (commentId, owner = "writer") => board.change({ id: 1, commentId, owner, action: "delete" });
  // 한 트랜잭션의 한도인 100개를 넘겨 나누어 지우는 경우까지 확인한다.
  for (let i = 0; i < 120; i++) { await react(1, "user" + i); await react(2, "user" + i); }
  assert.equal((await remove(2, "stranger")).status, 403);
  assert.deepEqual([left(1), left(2)], [120, 120]);
  assert.equal((await remove(2)).status, undefined);
  assert.deepEqual([left(1), left(2)], [120, 0]);
  assert.equal((await react(2, "late")).status, 404);
  assert.equal((await remove(null)).status, undefined);
  assert.equal(items.size, 0);
  assert.equal((await react(1, "late")).status, 404);
});

test("DynamoDB 게시판: 관리자 삭제는 권한 확인과 기록을 함께 저장하고 트랜잭션 한도를 지킨다", async () => {
  // 작성자가 지울 때는 한 번에 처리하지만 관리자 기록까지 더하면 100개를 넘는 댓글 수다.
  const { board, items } = fakeBoard(95);
  const admin = { username: "Operator", authVersion: 3, tokenHash: "hash" };
  const save = (PK, SK, item) => items.set(PK + "|" + SK, { PK, SK, ...item });
  const profile = isAdmin => save(accountKey("Operator"), "PROFILE", { authVersion: 3, isAdmin });
  save(sessionKey("hash"), "META", { authVersion: 3, expiresAt: Date.now() + 60000 });
  const events = () => [...items.values()].filter(item => item.entityType === "ADMIN_EVENT");
  const remove = (extra = {}) => board.change({ id: 1, owner: "operator", admin, action: "delete", ...extra });

  profile(false);
  await assert.rejects(remove(), { name: "TransactionCanceledException" });
  assert.equal(events().length, 0);
  assert.ok(await board.post(1));
  profile(true);
  assert.equal((await remove({ admin: undefined })).status, 403);
  assert.equal((await remove({ action: "edit", body: "바꿈" })).status, 403);
  assert.equal((await remove({ commentId: 2 })).status, undefined);
  assert.equal((await remove()).status, undefined);
  assert.deepEqual(events().map(({ actor, action, target }) => [actor, action, target]).sort(), [
    ["Operator", "delete_comment", "글 1 댓글 2"], ["Operator", "delete_post", "글 1"]]);
  assert.ok(![...items.values()].some(item => item.PK === boardPK(1)));
});
