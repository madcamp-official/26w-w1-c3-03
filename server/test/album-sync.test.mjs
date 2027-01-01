import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";
import { startServer } from "./helpers.mjs";

const source = name => stripTypeScriptTypes(readFileSync(new URL("../../client/src/" + name + ".ts", import.meta.url), "utf8"))
  .replace(/^import [^;]+;/gm, "").replaceAll("export ", "");
const code = source("request") + "\n" + source("useAlbum");
const tick = () => new Promise(resolve => setImmediate(resolve));

function client(fetch) {
  const reports = [], slots = [];
  let index;
  function useState(initial) {
    const i = index++;
    if (!(i in slots)) slots[i] = typeof initial === "function" ? initial() : initial;
    return [slots[i], next => slots[i] = next];
  }
  const ctx = {
    window: {
      flowBoot: {report:(kind, _, detail) => reports.push({kind, ...detail})},
      setTimeout(fn, ms) { if (ms <= 1000) return queueMicrotask(fn); return setTimeout(fn, ms); },
      clearTimeout,
    },
    fetch, AbortController, crypto, catalog:{cats:[1]}, useState, useCallback:f => f,
    useRef:current => useState({current})[0], useEffect(){}, useAchievements:() => ({sync:async () => {}}),
    useCloset: () => ({}),
  };
  runInNewContext(code, ctx);
  return {reports, request:ctx.requestAlbum, render() { index = 0; return ctx.useAlbum(false, 0); }};
}

test("실제 저장 후 응답이 유실돼도 한 번만 집계하고 다음 만남은 별도로 저장한다", async t => {
  const { url, store } = await startServer(t);
  const owner = "albumtest";
  const credentials = JSON.stringify({username:owner,password:"local-only-test"});
  const headers = {"content-type":"application/json"};
  const post = (path, body) => fetch(url + "/api/auth/" + path, {body, method:"POST", headers});
  assert.equal((await post("signup", credentials)).status, 201);
  headers.cookie = (await post("login", credentials)).headers.get("set-cookie").split(";")[0];
  const ids = [];
  const {request,reports} = client(async (_, opts) => {
    ids.push(JSON.parse(opts.body).requestId);
    const result = await post("album", opts.body);
    if (ids.length === 1) {
      assert.equal(result.status, 200);
      await result.text();
      throw new Error("lost response");
    }
    return result;
  });
  const meet = {action:"meet",cat:0};
  assert.equal((await request(owner, meet))[0].count, 1);
  assert.equal((await request(owner, meet))[0].count, 2);
  assert.equal(ids[0], ids[1]);
  assert.notEqual(ids[1], ids[2]);
  assert.equal(ids.length, 3);
  assert.deepEqual(reports, []);
  assert.equal((await post("album", JSON.stringify({...meet,owner,requestId:"bad"}))).status,400);
  const db = store.database;
  db.exec("CREATE TRIGGER reject_meet BEFORE INSERT ON cat_album BEGIN SELECT RAISE(ABORT,'fail'); END;");
  const body = JSON.stringify({...meet,owner,requestId:"a".repeat(32)});
  assert.equal((await post("album", body)).status,503);
  db.exec("DROP TRIGGER reject_meet");
  assert.equal((await (await post("album", body)).json()).entries[0].count,3);
});

const response = (data, status = 200) => ({ok:status === 200, status, json:async () => data});
test("일시 장애만 3회 재시도하고 마지막 실패의 작업·상태·횟수만 보고한다", async () => {
  for (const [status, retries] of [[0,3],[408,3],[503,3],[400,0],[401,0],[409,0]]) {
    let calls = 0;
    const {request,reports} = client(async () => {
      calls++;
      if (!status) throw new Error("private");
      return response({},status);
    });
    await assert.rejects(request("alice",{action:"read",cat:0}));
    assert.equal(calls, retries + 1);
    assert.deepEqual(reports, [{kind:"album",operation:"read",status,reason:status ? "http":"network",retries}]);
  }
});

test("도감 응답을 기다리지 않고 홈을 열고 뒤늦은 응답은 다른 계정에 적용하지 않는다", async () => {
  let release;
  let username = "alice";
  const {render} = client(async path => {
    if (path.endsWith("/me")) return response({username});
    if (username === "alice") await new Promise(resolve => { release = resolve; });
    return response({entries:[{count:9,unread:true}]});
  });
  await render().login();
  assert.equal(render().busy,false);
  assert.equal(render().syncing,true);
  assert.equal(render().username,"alice");
  username = null;
  await render().refresh();
  release();
  await tick();
  assert.equal(render().entries[0],null);
  assert.equal(render().username,null);
  assert.equal(render().syncing,false);
});

test("계정 전환 후 조회가 실패해도 이전 도감을 노출하지 않는다", async () => {
  let username = "alice";
  const {render} = client(async path => path.endsWith("/me") ? response({username})
    : username === "alice" ? response({entries:[{count:7,unread:true}]}) : response({},503));
  await render().refresh();
  assert.equal(render().entries[0].count,7);
  username = "bob";
  await render().refresh();
  assert.equal(render().username,"bob");
  assert.equal(render().entries[0],null);
  assert.equal(render().busy,false);
  assert.ok(render().error);
});

test("세션 갱신 도중 읽음 처리가 끝나도 로딩이 해제된다", async () => {
  let block = false, release, unread = true;
  const {render} = client(async (path, opts) => {
    if (path.endsWith("/me")) {
      if (block) await new Promise(resolve => release = resolve);
      return response({username:"alice"});
    }
    if (JSON.parse(opts.body).action === "read") unread = false;
    return response({entries:[{count:1,unread}]});
  });
  await render().refresh();
  block = true;
  const refresh = render().refresh();
  await tick();
  render().markRead(0);
  release();
  await refresh;
  assert.equal(render().busy,false);
  assert.equal(render().entries[0].unread,false);
});

test("읽음 처리 409는 새 계정으로 재전송하지 않고 401은 비회원으로 복구한다", async () => {
  let username = "alice";
  const writes = [];
  const {render} = client(async (path, opts) => {
    if (path.endsWith("/me")) return response({username});
    const body = JSON.parse(opts.body);
    if (body.action === "read") {
      writes.push(body.owner);
      return response({},username ? 409 : 401);
    }
    return response({entries:[{count:username === "alice" ? 7 : 2,unread:true}]});
  });
  await render().refresh();
  username = "bob";
  render().markRead(0);
  await tick();
  assert.equal(render().username,"bob");
  assert.equal(render().entries[0].count,2);
  username = null;
  render().markRead(0);
  await tick();
  assert.equal(render().username,null);
  assert.equal(render().entries[0],null);
  assert.equal(render().busy,false);
  assert.deepEqual(writes,["alice","bob"]);
});

test("조회 중 연속으로 계정이 바뀌어도 세션 재확인은 한 번만 수행한다", async () => {
  let checks = 0;
  const {render} = client(async path => path.endsWith("/me")
    ? response({username:"user"+ ++checks}) : response({},409));
  await render().refresh();
  assert.equal(checks,2);
  assert.equal(render().username,null);
  assert.equal(render().busy,false);
  assert.ok(render().error);
});
