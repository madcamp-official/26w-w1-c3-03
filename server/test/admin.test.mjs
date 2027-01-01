import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServer, connectClient, dispatch, matchPair } from "./helpers.mjs";

test("관리자 전용 페이지, 권한 변경, 검색 및 실시간 통계", {timeout: 15000}, async t => {
  const dir = mkdtempSync(join(tmpdir(), "flow-admin-"));
  const databasePath = join(dir, "temp.sqlite");
  const app = await startServer(t, { databasePath });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = app.store.database;
  const base = app.url + "/api/auth/";
  const role = action => execFileSync(process.execPath, [
    fileURLToPath(new URL("../db/admin.mjs", import.meta.url)), action, "Owner",
  ], { env: { ...process.env, DB_PATH: databasePath } });
  const post = action => fetch(base + action, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "owner", password: "test-only-123", isAdmin: true }),
  });
  const login = async () => (await post("login")).headers.get("set-cookie").split(";")[0];
  let cookie = "";
  const get = path => fetch(base + path, { headers: { cookie } });
  for (const path of ["admin", "admin/stats"]) assert.equal((await get(path)).status, 401);
  assert.equal((await post("signup")).status, 201);
  cookie = await login();
  for (const path of ["admin", "admin/stats"]) assert.equal((await get(path)).status, 403);
  role("grant");
  assert.equal((await get("admin")).status, 401);
  cookie = await login();
  assert.equal((await (await get("me")).json()).isAdmin, true);
  const page = await get("admin");
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("cache-control"), "no-store");
  const html = await page.text();
  assert.match(html, /회원 목록/);
  new Function(html.match(/<script>([\s\S]+)<\/script>/)[1]);
  const insert = db.prepare("INSERT INTO accounts VALUES (?, randomblob(16), randomblob(32))");
  for (let i = 0; i < 22; i++) insert.run("user_" + i);
  const id = randomUUID();
  const a = await connectClient(t, app.url, {auth:{clientId:id}});
  await connectClient(t, app.url, {auth:{clientId:id}});
  const b = await connectClient(t, app.url);
  const c = await connectClient(t, app.url);
  await matchPair(app, a, b);
  await dispatch(app, c, "join_queue");
  const response = await get("admin/stats?q=OWN");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), {
    online: 3, rooms: 1, waiting: 1, total: 23, count: 1, page: 1, pages: 1,
    members: [{username: "owner", admin: 1}],
  });
  await dispatch(app, c, "leave_queue");
  await dispatch(app, a, "leave_room");
  const last = await (await get("admin/stats?page=2")).json();
  assert.equal(last.members.length, 3);
  assert.equal(last.waiting, 0);
  assert.equal(last.rooms, 0);
  assert.equal((await get("admin/stats?page=-1")).status, 400);
  role("revoke");
  assert.equal((await get("admin/stats")).status, 401);
  cookie = await login();
  assert.equal((await get("admin")).status, 403);
});
