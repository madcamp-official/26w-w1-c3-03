import * as rules from "../achievementRules.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { startServer, connectClient, dispatch } from "./helpers.mjs";
import items from "../closet.json" with { type: "json" };
import titles from "../titles.json" with { type: "json" };
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { stripTypeScriptTypes } from "node:module";

function source(name) {
  const code = readFileSync(new URL("../../client/src/" + name + ".ts", import.meta.url), "utf8");
  return stripTypeScriptTypes(code).replace(/^import [^;]+;/gm, "").replace(/^export \{ pieces \};/gm, "").replaceAll("export ", "");
}

test("각 소품은 획득 목표를 채운 시점부터 저장할 수 있고 다른 계정과 분리된다", () => {
  const storage = new Map();
  const ctx = {
    titles, pieces: items, ...rules, createContext() {}, useEffect() {},
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    useState: init => [init(), () => {}],
  };
  runInNewContext(source("achievements") + "\n" + source("closet"), ctx);
  function render(counts, owner = "member") {
    const options = ctx.titleList(counts, false);
    return ctx.useCloset(owner, { counts, options });
  }
  for (const [id, { goal, target }] of Object.entries(items)) {
    const counts = { clicks: 0, chats: 0, wins: 0, spins: 0, [goal]: target - 1 };
    assert.equal(render(counts).save([id]), false, id);
    counts[goal]++;
    assert.equal(render(counts).save([id]), true, id);
    assert.deepEqual([...render(counts).outfit], [id]);
    assert.equal(render(counts, "other").outfit.length, 0);
  }
  const all = render({ clicks: 100, chats: 10, wins: 30, spins: 30 });
  assert.equal(all.save(["master", "chef"]), false);
  assert.equal(all.save(["master", "first", "rookie"]), true);
  assert.equal(all.save([]), true);
  storage.set("catline.closet.v1.guest", '["master"]');
  const guest = render({ clicks: 100, chats: 10, wins: 30, spins: 30 }, null);
  assert.equal(guest.ready, false);
  assert.equal(guest.outfit.length, 0);
  assert.equal(guest.fresh.length, 0);
  assert.equal(guest.save(["master"]), false);
  assert.equal(guest.save([]), false);
});

test("소품 36종은 각자 그림이 있고 부위별로 12개씩이다", () => {
  for (const id of Object.keys(items)) {
    const svg = readFileSync(new URL("../../client/public/closet/" + id + ".svg", import.meta.url), "utf8");
    assert.match(svg, /<svg /);
  }
  for (const slot of [0, 1, 2]) assert.equal(Object.values(items).filter(p => p.slot === slot).length, 12);
});

test("매칭은 부위별 허용된 소품만 상대에게 전달하고 다음 방에는 이전 장식을 남기지 않는다", async t => {
  const app = await startServer(t);
  const db = app.store.database;
  db.exec("INSERT INTO accounts (username, salt, password_hash) VALUES ('a', x'00', x'00'), ('b', x'01', x'01')");
  for (const name of ["a","b"]) db.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(name, name, Date.now() + 60000);
  const a = await connectClient(t, app.url), b = await connectClient(t, app.url);
  const first = once(a, "matched"), second = once(b, "matched");
  await dispatch(app, a, "join_queue", { sessionId: "a", outfit: ["master", "first", "rookie"] });
  await dispatch(app, b, "join_queue", { sessionId: "b", outfit: ["paw", "chef", "../x"] });
  assert.deepEqual((await first)[0].partnerOutfit, ["paw"]);
  assert.deepEqual((await second)[0].partnerOutfit, ["master", "first", "rookie"]);
  await dispatch(app, a, "leave_room");
  const next = once(b, "matched");
  const expired = once(a, "matched");
  await dispatch(app, a, "join_queue", { outfit: ["master"] });
  await dispatch(app, b, "join_queue", {});
  assert.equal((await next)[0].partnerOutfit, undefined);
  assert.equal((await expired)[0].partnerOutfit, undefined);
  await dispatch(app, b, "leave_room");
  const afterLogout = once(b, "matched");
  await dispatch(app, a, "join_queue", { sessionId: "a", outfit: ["master"] });
  db.exec("DELETE FROM sessions WHERE username = 'a'");
  await dispatch(app, b, "join_queue", {});
  assert.equal((await afterLogout)[0].partnerOutfit, undefined);
});

test("대화 중 처음 입은 소품과 해제를 상대에게 전달하고 손님과 만료된 세션은 거부한다", async t => {
  const app = await startServer(t);
  const db = app.store.database;
  db.exec("INSERT INTO accounts (username, salt, password_hash) VALUES ('a', x'00', x'00')");
  db.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run("a", "a", Date.now() + 60000);
  const a = await connectClient(t, app.url), b = await connectClient(t, app.url);
  const matched = once(a, "matched");
  await dispatch(app, a, "join_queue", { sessionId: "a" });
  await dispatch(app, b, "join_queue", {});
  await matched;
  const changed = once(b, "partner_outfit");
  await dispatch(app, a, "set_outfit", ["paw", "chef", "../x"]);
  assert.deepEqual((await changed)[0], ["paw"]);
  const removed = once(b, "partner_outfit");
  await dispatch(app, a, "set_outfit", []);
  assert.deepEqual((await removed)[0], []);
  db.exec("DELETE FROM sessions");
  for (const client of [a, b]) {
    await dispatch(app, client, "set_outfit", ["master"]);
    assert.equal(app.io.sockets.sockets.get(client.id).data.outfit, undefined);
  }
});
