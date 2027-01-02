import { test } from "node:test";
import assert from "node:assert/strict";
import { connectClient, flushClients, startServer } from "./helpers.mjs";

test("홍보 글은 전체와 홍보 목록에만 나타나며 링크와 댓글을 유지한다", async t => {
  const app = await startServer(t);
  const reader = await connectClient(t, app.url);
  const events = [];
  reader.on("board_post", post => events.push(post));
  const board = app.url + "/api/auth/board";
  const write = (path, data) => fetch(board + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  const body = "캠퍼스 지도\nhttps://example.org/map?a=1&b=2";
  const created = await write("", { title: "[산책팀] 지도", category: "홍보", body });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  assert.equal((await write("?id=" + id, { body: "잘 써봤어요!" })).status, 201);
  for (const category of ["", "홍보", "잡담", "같이해요", "질문"]) {
    const { posts } = await (await fetch(board + "?category=" + category)).json();
    assert.deepEqual(posts.map(p => p.id), !category || category === "홍보" ? [id] : []);
  }
  const detail = await (await fetch(board + "?id=" + id)).json();
  assert.equal(detail.body, body);
  assert.equal(detail.comments.length, 1);
  await flushClients(app, reader);
  assert.deepEqual(events, [{ id, category: "홍보" }]);
});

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

test("이모지는 글과 댓글마다 한 사람이 5개까지 달고 취소할 수 있다", async t => {
  const { url, store } = await startServer(t);
  const board = url + "/api/auth/board";
  const [me, other] = ["a", "b"].map(c => "flow_board=" + c.repeat(48));
  async function call(path, body, cookie = me) {
    const response = await fetch(board + path, {
      ...(body && { method: "POST", body: JSON.stringify(body) }), headers: { "Content-Type": "application/json", cookie },
    });
    return { status: response.status, body: await response.json() };
  }
  const { id } = (await call("", { title: "야식", category: "잡담", body: "치킨?" })).body;
  const path = "?id=" + id;
  await call(path, { body: "좋아요" });
  const comment = (await call(path)).body.comments[0].id;
  const react = (reaction, on = true, cookie = me, entry) => call(path, { reaction, on, entry }, cookie);

  assert.deepEqual((await call(path)).body.reactions, []);
  const saved = await react("heart");
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body, { reactions: [{ emoji: "heart", count: 1, mine: 1 }] });
  await react("heart"); // 같은 요청을 다시 보내도 한 번만 센다.
  assert.deepEqual((await react("heart", true, other)).body.reactions, [{ emoji: "heart", count: 2, mine: 1 }]);
  for (const emoji of ["laugh", "sad", "ok", "no"]) assert.equal((await react(emoji)).status, 200);
  const limited = await react("zzz");
  assert.equal(limited.status, 409);
  assert.match(limited.body.error, /5개/);
  assert.equal((await react("heart")).status, 200);
  assert.equal((await react("zzz", true, other)).status, 200);
  assert.equal((await react("zzz", true, me, comment)).status, 200); // 댓글은 따로 센다.
  assert.equal((await react("no", false)).status, 200);
  assert.equal((await react("zzz")).status, 200);

  const detail = (await call(path, undefined, other)).body;
  assert.deepEqual(detail.reactions.map(r => [r.emoji, r.count, r.mine]),
    [["heart", 2, 1], ["laugh", 1, 0], ["sad", 1, 0], ["ok", 1, 0], ["zzz", 2, 1]]);
  assert.deepEqual(detail.comments[0].reactions, [{ emoji: "zzz", count: 1, mine: 0 }]);
  assert.ok(!JSON.stringify(detail).includes("author"));
  const [listed] = (await call("")).body.posts;
  assert.equal(listed.replies, 1);
  assert.deepEqual(listed.reactions[0], { emoji: "heart", count: 2 });

  for (const body of [{ reaction: "fire", on: true }, { reaction: "heart" }, { reaction: "heart", on: true, entry: "1" }]) {
    assert.equal((await call(path, body)).status, 400);
  }
  const another = (await call("", { title: "다른 글", category: "잡담", body: "안녕" })).body.id;
  assert.equal((await react("heart", true, me, another)).status, 404);
  assert.equal((await call("?id=" + comment, { reaction: "heart", on: true })).status, 404);
  assert.equal((await call("?id=900", { reaction: "heart", on: true })).status, 404);

  store.database.prepare("DELETE FROM board_entries WHERE id=?").run(id);
  assert.equal(store.database.prepare("SELECT count(*) n FROM board_reactions").get().n, 0);
});
