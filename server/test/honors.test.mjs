import * as rules from "../achievementRules.mjs";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { syncAchievements } from "../achievements.mjs";
import { startServer, connectClient, dispatch } from "./helpers.mjs";

test("히든 업적은 중복 전송과 다른 기기의 이전 기록에도 유지되고 계정별로 분리된다", t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
  db.exec("INSERT INTO accounts (username, salt, password_hash) VALUES ('a', x'00', x'00'), ('b', x'01', x'01')");
  const base = { source: "a".repeat(32), clicks: 0, wins: 0, spins: 0 };
  const save = extra => syncAchievements(db, "a", { ...base, ...extra });
  assert.equal(save({ clicks: 9, secrets: ["rapid", "other"] }), null);
  assert.equal(save({ secrets: "draw" }), null);
  assert.deepEqual(save({ secrets: ["explore", "explore"] }).secrets, ["explore"]);
  assert.deepEqual(save({ source: "b".repeat(32), secrets: ["draw"] }).secrets, ["draw", "explore"]);
  assert.deepEqual({ ...save({}) }, { clicks: 0, wins: 0, spins: 0, secrets: ["draw", "explore"] });
  assert.deepEqual(save({secrets:["rebound","buffet","buffet"]}).secrets, ["buffet","draw","explore","rebound"]);
  assert.deepEqual(save({}).secrets, ["buffet","draw","explore","rebound"]);
  assert.equal(syncAchievements(db, "b", base).secrets, undefined);
});

test("채팅 상대에게는 등록된 칭호만 전달하고 임의 문구와 업적 목록은 보내지 않는다", async t => {
  const app = await startServer(t);
  const a = await connectClient(t, app.url);
  const b = await connectClient(t, app.url);
  const first = once(a, "matched"), second = once(b, "matched");
  await dispatch(app, a, "join_queue", { cat: 0, title: "explore" });
  await dispatch(app, b, "join_queue", { cat: 1, title: "임의 문구" });
  assert.equal((await first)[0].partnerTitle, undefined);
  const [match] = await second;
  assert.equal(match.partnerTitle, "탐험가");
  assert.equal(match.secrets, undefined);
});

test("연승과 같은 메뉴 기록은 중간에 끊기면 다시 세고, 연속 터치는 3초 안에서만 센다", () => {
  let now = 0;
  const source = readFileSync(new URL("../../client/src/achievements.ts", import.meta.url), "utf8");
  const code = stripTypeScriptTypes(source).replace(/^import [^;]+;/gm, "").replaceAll("export ", "");
  const { discover, newRun, titleList, challengeList } = runInNewContext(code + "\n({ discover, newRun, titleList, challengeList })", {
    ...rules, createContext() {}, performance: { now: () => now },
  });
  const attempts = newRun();
  const play = event => discover(attempts, event);
  assert.equal(play("loss"), undefined);
  assert.equal(play("loss"), undefined);
  assert.equal(play("wins"), "rebound");
  assert.equal(play("wins"), undefined);
  assert.equal(play("wins"), "streak");
  for (const name of ["라면", "김밥", "초밥", "된장국", "초밥"]) {
    assert.equal(discover(attempts, "spins", name), undefined);
  }
  assert.equal(discover(attempts, "spins", "우동"), "buffet");
  assert.equal(discover(newRun(), "spins", "우동"), undefined);
  const almost = challengeList({chats:49, clicks:24, spins:49, wins:19, secrets:["draw","rapid","rapid"]}, [1,2]);
  assert.equal(almost.length,8);
  assert.ok(almost.every(c => !c.earned));
  const all = challengeList({chats:50, clicks:25, spins:50, wins:20, secrets:["draw","rapid","explore"]}, [40,2,2,2,2,2]);
  assert.ok(all.every(c => c.earned && c.value === c.target));
  assert.equal(new Set(all.map(c => c.id)).size,8);
  const run = newRun();
  const act = (event, menu) => discover(run, event, menu);
  for (const action of ["wins", "wins", "loss", "wins", "wins"]) assert.equal(act(action), undefined);
  assert.equal(act("wins"), "streak");
  assert.equal(act("draw"), "draw");
  assert.equal(act("wins"), undefined);
  for (const name of ["김밥", "김밥", "라면", "라면"]) assert.equal(act("spins", name), undefined);
  assert.equal(act("spins", "라면"), "lucky");
  for (let i = 0; i < 9; i++) assert.equal(act("clicks"), undefined);
  now = 3001;
  for (let i = 0; i < 9; i++) assert.equal(act("clicks"), undefined);
  assert.equal(act("clicks"), "rapid");
  const items = titleList({ chats: 1, clicks: 99, wins: 9, spins: 30, secrets: ["draw"] }, false);
  assert.deepEqual(Array.from(items.filter(item => item.earned), item => item.id),
    ["first", "paw", "rookie", "taster", "chef", "draw"]);
  const catalog = JSON.parse(readFileSync(new URL("../titles.json", import.meta.url), "utf8"));
  const complete = titleList({ chats: 20, clicks: 300, wins: 30, spins: 30 }, true);
  assert.deepEqual(Array.from(complete, item => item.id).sort(), Object.keys(catalog).sort());
  assert.equal(complete.filter(item => item.earned && !("target" in item)).length, 14);
  assert.deepEqual(Array.from(complete.filter(item => item.earned && "target" in item), item => item.id),
    ["variety", "strategist"]);
  for (const wins of [9, 10]) {
    const list = titleList({ chats: 20, clicks: 100, wins, spins: 30 }, false);
    assert.equal(list.find(item => item.id === "allround").earned, wins === 10);
  }
});
