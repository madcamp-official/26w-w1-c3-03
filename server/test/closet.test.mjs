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

test("각 소품은 기존 칭호의 목표를 채운 시점부터 저장할 수 있고 다른 계정과 분리된다", () => {
  const storage = new Map();
  const ctx = {
    titles, pieces: items, createContext() {}, useEffect() {},
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    useState: init => [init(), () => {}],
  };
  runInNewContext(source("achievements") + "\n" + source("closet"), ctx);
  function render(counts, owner = null) {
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
});

test("소품 9종은 칭호와 연결되고 부위별로 세 개씩이다", () => {
  for (const id of Object.keys(items)) assert.ok(titles[id]);
  for (const slot of [0, 1, 2]) assert.equal(Object.values(items).filter(p => p.slot === slot).length, 3);
});

test("매칭은 부위별 허용된 소품만 상대에게 전달하고 다음 방에는 이전 장식을 남기지 않는다", async t => {
  const app = await startServer(t);
  const a = await connectClient(t, app.url), b = await connectClient(t, app.url);
  const first = once(a, "matched"), second = once(b, "matched");
  await dispatch(app, a, "join_queue", { outfit: ["master", "first", "rookie"] });
  await dispatch(app, b, "join_queue", { outfit: ["paw", "chef", "../x"] });
  assert.deepEqual((await first)[0].partnerOutfit, ["paw"]);
  assert.deepEqual((await second)[0].partnerOutfit, ["master", "first", "rookie"]);
  await dispatch(app, a, "leave_room");
  const next = once(b, "matched");
  await dispatch(app, a, "join_queue", {});
  await dispatch(app, b, "join_queue", {});
  assert.equal((await next)[0].partnerOutfit, undefined);
});
