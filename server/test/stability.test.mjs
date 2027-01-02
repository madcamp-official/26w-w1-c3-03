import * as rules from "../achievementRules.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";
import { createAssetCache } from "../static.mjs";
import { clientAddress, createHealth } from "../health.mjs";
import { startServer } from "./helpers.mjs";

const read = path => readFileSync(new URL("../../client/" + path, import.meta.url), "utf8");
const source = name => stripTypeScriptTypes(read("src/" + name + ".ts"))
  .replace(/^import [^;]+;/gm, "").replaceAll("export ", "");

test("프록시가 추가한 마지막 IP만 사용하고 직접 연결과 잘못된 헤더는 무시한다", () => {
  const address = (remoteAddress, header) => clientAddress({
    socket: { remoteAddress }, headers: { "x-forwarded-for": header },
  });
  assert.deepEqual(address("::ffff:127.0.0.1", "1.2.3.4, 192.0.2.3"), {ip:"192.0.2.3", forwarded:true});
  assert.equal(address("::1", "192.0.2.4").ip, "192.0.2.4");
  assert.equal(address("::1", "192.0.2.4, invalid").ip, "::1");
  assert.equal(address("192.0.2.1", "192.0.2.4").ip, "192.0.2.1");
});

test("압축 캐시는 바이트와 개수 상한 내에서 최근 항목을 유지한다", () => {
  const cache = createAssetCache(5, 2);
  cache.set("a", Buffer.alloc(2));
  cache.set("b", Buffer.alloc(2));
  cache.get("a");
  cache.set("c", Buffer.alloc(1));
  assert.equal(cache.get("b"), undefined);
  cache.set("c", Buffer.alloc(3));
  assert.equal(cache.get("a").length, 2);
  cache.set("d", Buffer.alloc(4));
  assert.equal(cache.get("c"), undefined);
  cache.set("e", Buffer.alloc(6));
  assert.equal(cache.get("e"), undefined);
  assert.equal(cache.get("d").length, 4);
});

test("DB 장애는 공개 상태에서 503만 반환하고 오류는 복구 후 최신 100건까지 저장한다", async t => {
  const app = await startServer(t);
  const db = app.store.database;
  db.exec("ALTER TABLE accounts RENAME TO unavailable");
  const res = await fetch(app.url + "/healthz");
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), {ok:false});
  db.exec("ALTER TABLE unavailable RENAME TO accounts");
  const health = createHealth();
  health.attach(db);
  db.exec("PRAGMA query_only = ON");
  for (let i = 0; i < 105; i++) health.record("db", "save_message", new Error("private"));
  const req = {socket:{}, headers:{}};
  assert.equal(health.snapshot(req).unsaved, 100);
  db.exec("PRAGMA query_only = OFF");
  assert.equal(health.snapshot(req).unsaved, 0);
  app.httpServer.once("error", () => {});
  app.httpServer.emit("error", Object.assign(new Error("private"), {code:"EIO"}), 0);
  const rows = db.prepare("SELECT * FROM server_events ORDER BY id DESC").all();
  assert.equal(rows.length, 100);
  assert.equal(rows[0].code, "EIO");
  assert.doesNotMatch(JSON.stringify(rows), /private/);
});

test("시작 시간 초과는 한 번만 재시도하고 늦은 렌더링 성공 시 안내를 지운다", () => {
  for (const retry of [false,true]) {
    let timeout, reloads = 0;
    const panel = { hidden:false };
    const ctx = {
      window:{addEventListener(){}}, navigator:{onLine:true}, URL,
      document:{querySelector(){}, addEventListener(){}, getElementById:id => id === "boot-panel" ? panel : {}},
      location:{href:"https://example.org/", search:retry ? "?flow_retry=1" : "", replace(){ reloads++; }},
      setTimeout:f => { timeout = f; }, clearTimeout(){}, fetch:async () => {},
    };
    runInNewContext(read("index.html").match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
    timeout();
    assert.equal(reloads, retry ? 0 : 1);
    ctx.window.flowBoot.mounted();
    assert.equal(panel.hidden, true);
    ctx.window.flowBoot.fatal();
    assert.equal(panel.hidden, false);
  }
});

function clock() {
  const tasks = new Map();
  return {
    setTimeout(fn, ms) { tasks.set(fn, ms); return fn; },
    clearTimeout(fn) { tasks.delete(fn); },
    fire(ms) {
      const task = [...tasks.keys()].find(fn => tasks.get(fn) === ms);
      assert.ok(task, "missing timer " + ms);
      tasks.delete(task);
      task();
    },
    tasks, setInterval(){}, clearInterval(){},
  };
}

test("업적 전송이 멈춰도 로그인 갱신이 완료되고 계정 응답 본문도 8초에 중단한다", async () => {
  const reports = [];
  const window = {...clock(), flowBoot:{report:kind => reports.push(kind)}};
  const ctx = {
    crypto, ...rules, createContext(){}, useState:v => [typeof v === "function" ? v() : v, () => {}],
    useRef:current => ({current}), useCallback:f => f, useEffect(){}, catalog:{cats:[]},
    useCloset: () => ({}),
    window, clearTimeout:window.clearTimeout, AbortController,
    fetch:async (url, opts) => {
      const action = opts.body && JSON.parse(opts.body).action;
      return {ok:true, json:async () => {
        if (action === "achievements" || url === "/api/auth/login") {
          opts.signal.throwIfAborted();
          await new Promise((_, reject) => opts.signal.addEventListener("abort", () => reject(opts.signal.reason)));
        }
        return {username:"test", entries:[]};
      }};
    },
  };
  runInNewContext(source("request") + "\nconst useAchievements = (() => {" + source("achievements") +
    ";return useAchievements})();\n" + source("useAlbum") + "\nglobalThis.app = useAlbum(false,0)", ctx);
  await ctx.app.refresh();
  assert.equal(window.tasks.size, 1);
  window.fire(8000);
  const login = ctx.requestJson("/api/auth/login", "account");
  await new Promise(resolve => setImmediate(resolve));
  window.fire(8000);
  await assert.rejects(login, {name:"AbortError"});
  assert.deepEqual(reports, ["achievement", "account"]);
  assert.equal(window.tasks.size, 0);
});

test("매칭 등록 응답 누락 시 재접속하고 확인·취소·30초 만료 시 재시도를 멈춘다", () => {
  const window = clock(), slots = [], joins = [];
  const socket = Object.assign(new EventEmitter(), {
    connected:false,
    connect(){ this.connected = true; this.emit("connect"); },
    disconnect(){ this.connected = false; this.emit("disconnect"); },
  });
  const newGames = ["baseball"];
  socket.on("join_queue", data => {
    joins.push(data.cat);
    assert.equal(data.games, newGames); // 재시도할 때도 지원하는 게임을 알린다.
  });
  let i = 0;
  function useState(v) {
    const n = i++;
    if (!(n in slots)) slots[n] = v;
    return [slots[n], x => slots[n] = typeof x === "function" ? x(slots[n]) : x];
  }
  const ctx = { window, socket, newGames, useCallback:f => f, catalog:{chatSeconds:120}, useState,
    useRef:v => useState({current:v})[0], useEffect:f => { const n = i++; slots[n] ??= f(); } };
  runInNewContext(source("useChat"), ctx);
  const render = () => { i = 0; return ctx.useChat(); };
  render().start(3);
  window.fire(5000);
  window.fire(1500);
  assert.deepEqual(joins, [3,3]);
  socket.emit("waiting");
  assert.equal(render().status, "waiting");
  assert.equal(window.tasks.size, 0);
  render().cancel();
  render().start(2);
  window.fire(5000);
  render().cancel();
  assert.equal(window.tasks.size, 0);
  render().start(1);
  window.fire(30000);
  assert.equal(render().joining, false);
  assert.equal(render().status, "home");
  assert.ok(render().notice);
  assert.equal(window.tasks.size, 0);
  render().start(4);
  socket.emit("waiting");
  const before = joins.length;
  socket.connected = false;
  socket.emit("disconnect", "io server disconnect");
  assert.equal(render().status, "home");
  assert.match(render().notice, /세션이 종료/);
  assert.equal(render().sessionEnded, 1);
  assert.equal(window.tasks.size, 0);
  assert.equal(joins.length, before);
});
