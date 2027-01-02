import { test } from "node:test";
import assert from "node:assert/strict";
import { connectClient, flushClients, startServer } from "./helpers.mjs";

test("board entries are shared, but author identities stay private", async t => {
  const app = await startServer(t);
  const { url } = app;
  const reader = await connectClient(t, url);
  const notifications = [];
  reader.on("board_post", data => notifications.push(data));
  const board = url + "/api/auth/board";
  const post = (path, body, cookie = "") => fetch(board + path, {
    method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body),
  });
  const initial = await fetch(board);
  const cookie = initial.headers.get("set-cookie").split(";")[0];
  const cat = (await initial.json()).cat;
  const data = { title: "  저녁  ", category: "같이해요", body: "산책 가요" };
  for (const patch of [{ title: " " }, { body: "a".repeat(1001) }, { category: "전체" }]) {
    assert.equal((await post("", { ...data, ...patch })).status, 400);
  }
  const created = await post("", data, cookie);
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const path = "?id=" + id;
  assert.equal((await post(path, { body: " " })).status, 400);
  assert.equal((await post("?id=900", { body: "안녕" })).status, 404);
  assert.equal((await post(path, { body: "저요!" })).status, 201);
  await post(path, { body: "좋아요!" }, cookie);
  const item = await (await fetch(board + path, { headers: { cookie } })).json();
  assert.equal(item.title, "저녁");
  assert.equal(item.cat, cat);
  assert.equal(item.mine, 1);
  assert.deepEqual(item.comments.map(c => [c.mine, c.writer]), [[0,0],[1,1]]);
  assert.ok(!("author" in item) && item.comments.every(c => !("author" in c)));
  const list = await (await fetch(board + "?category=같이해요")).json();
  assert.equal(list.posts[0].mine, 0);
  assert.equal(list.posts[0].replies, 2);
  assert.deepEqual((await (await fetch(board + "?category=잡담")).json()).posts, []);
  assert.deepEqual((await (await fetch(board + "?before=" + id)).json()).posts, []);
  await flushClients(app, reader);
  assert.deepEqual(notifications, [{ id, category: data.category }]);
});
