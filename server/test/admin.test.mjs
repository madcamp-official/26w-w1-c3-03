import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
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
  const errors = "admin/dashboard?view=errors";
  const health = "admin/dashboard?view=health";
  assert.equal((await get(health)).status, 401);
  assert.equal((await get(errors)).status, 401);
  for (const path of ["admin", "admin/stats"]) assert.equal((await get(path)).status, 401);
  assert.equal((await post("signup")).status, 201);
  cookie = await login();
  assert.equal((await get(errors)).status, 403);
  for (const path of ["admin", "admin/stats"]) assert.equal((await get(path)).status, 403);
  assert.equal((await get(health)).status, 403);
  role("grant");
  assert.equal((await get("admin")).status, 401);
  cookie = await login();
  assert.equal((await (await get("me")).json()).isAdmin, true);
  const page = await get("admin");
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("cache-control"), "no-store");
  const html = await page.text();
  assert.match(html, /회원 목록/);
  assert.match(html, /브라우저 오류/);
  assert.match(html, /서버 상태/);
  assert.deepEqual(await (await fetch(app.url + "/healthz")).json(), {ok:true});
  db.exec("ALTER TABLE client_errors RENAME TO unavailable");
  assert.equal((await get(errors)).status, 503);
  db.exec("ALTER TABLE unavailable RENAME TO client_errors");
  const status = await (await get(health)).json();
  assert.ok(status.dbBytes > 0 && status.rss > 0);
  assert.equal(status.failures[0].operation, "admin/dashboard");
  assert.equal(status.failures[0].area, "db");
  assert.doesNotMatch(JSON.stringify(status.failures), /client_errors|owner|SELECT/i);
  const incident = {kind:"script", retry:true, build:"abcdEF12", line:0, column:0};
  const submit = event => fetch(app.url + "/api/client-errors", {
    method:"POST", headers:{"Content-Type":"application/json","User-Agent":"private-data Chrome/123.1"},
    body:JSON.stringify(event),
  });
  assert.equal((await submit({...incident, message:"private"})).status,400);
  assert.equal((await submit({...incident, kind:"secret"})).status,400);
  assert.equal((await submit({...incident, build:"https://example.org/secret"})).status,400);
  assert.equal((await submit(incident)).status,204);
  const errorResponse = await get(errors);
  assert.equal(errorResponse.headers.get("cache-control"), "no-store");
  const reports = await errorResponse.json();
  assert.deepEqual(reports.errorCounts, [{kind:"script", n:1}]);
  assert.equal(reports.errors.length,1);
  assert.equal(reports.errors[0].browser, "Chrome 123");
  assert.equal(reports.errors[0].retry,1);
  assert.doesNotMatch(JSON.stringify(reports), /private|secret/);
  const album = {operation:"meet", status:503, retries:3, reason:"http"};
  assert.equal((await submit({...incident, album})).status, 400);
  assert.equal((await submit({...incident, kind:"album", album:{...album, owner:"private"}})).status, 400);
  assert.equal((await submit({...incident, kind:"album", album:{...album, status:999}})).status, 400);
  assert.equal((await submit({...incident, kind:"album", album})).status, 204);
  const [detail, legacy] = (await (await get(errors)).json()).errors;
  for (const [key, value] of Object.entries(album)) assert.equal(detail[key], value);
  assert.equal(legacy.operation, null);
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
  await dispatch(app, a, "game_action", { revision:0, action:"invite", kind:"tic" });
  await dispatch(app, b, "game_action", { revision:1, action:"accept" });
  const live = await (await get("admin/dashboard")).json();
  assert.equal(live.games.tic, 1);
  assert.ok(live.queuedAt && live.oldestRoom);
  assert.equal(live.online, 3);
  assert.equal(live.waiting, 1);
  assert.equal(live.rooms, 1);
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

test("통계 캐시는 DB·조회 기간별로 분리하며 15초 만료와 한국 자정에 갱신한다", async t => {
  const { cachedReport } = await import("../admin.mjs");
  const db = (await startServer(t)).store.database;
  const other = (await startServer(t)).store.database;
  const now = Date.parse("2026-03-01T23:59:40+09:00");
  const first = cachedReport(db, now, 7);
  db.prepare("INSERT INTO rooms(started_at) VALUES (?)").run(now + 1);
  assert.equal(cachedReport(db, now + 14999, 7), first);
  assert.equal(cachedReport(db, now + 5000, 14).series.at(-1).rooms, 1);
  const updated = cachedReport(db, now + 15000, 7);
  assert.equal(updated.series.at(-1).rooms, 1);
  assert.equal(cachedReport(other, now + 15000, 7).series.at(-1).rooms, 0);
  assert.equal(cachedReport(db, now + 20000, 7).series.at(-1).date, "2026-03-02");
});

test("한국 시간 자정 통계와 익명 참여자 중복 제거", async t => {
  const { report } = await import("../admin.mjs");
  const {store} = await startServer(t);
  const db = store.database;
  const midnight = Date.parse("2026-03-02T00:00:00+09:00");
  for (const time of [midnight - 3000, midnight, midnight + 2000]) {
    const id = db.prepare("INSERT INTO rooms(started_at) VALUES (?)").run(time).lastInsertRowid;
    const user = db.prepare("INSERT INTO participants(room_id,client_id_hash,nickname) VALUES (?,?,?)")
      .run(id, "a".repeat(64), "cat").lastInsertRowid;
    db.prepare("INSERT INTO messages(room_id,participant_id,text,sent_at) VALUES (?,?,?,?)")
      .run(id, user, "private", time + 10);
    db.prepare("UPDATE rooms SET ended_at=? WHERE id=?").run(time + 1000, id);
  }
  const result = report(db, midnight + 5000, 7);
  assert.equal(result.series.length, 7);
  assert.equal(result.hours[23], 1);
  assert.equal(result.hours[0], 2);
  assert.equal(result.series.at(-2).date, "2026-03-01");
  assert.deepEqual(result.series.at(-1), {
    date:"2026-03-02", rooms:2, participants:1, messages:2, completed:2, duration:2000, signups:0,
  });
});

test("관리자 통계, 회원 필터, 일반 회원 세션 종료 및 관리자 비밀번호 변경", {timeout:20000}, async t => {
  const app = await startServer(t);
  const db = app.store.database;
  const base = app.url + "/api/auth/";
  const credentials = {username:"operator", password:"only-for-testing"};
  const person = {username:"ordinary", password:"only-for-testing"};
  const post = (path, body, cookie="", custom="1") => fetch(base + path, {
    method:"POST", headers:{"Content-Type":"application/json", cookie,"X-Flow-Admin":custom}, body:JSON.stringify(body),
  });
  const get = (params, cookie="") => fetch(base + "admin/dashboard?" + params, {headers:{cookie}});
  const login = async info => (await post("login", info)).headers.get("set-cookie").split(";")[0];
  await post("signup",credentials);
  await post("signup",person);
  db.exec("INSERT INTO administrators VALUES ('operator')");
  const admin = await login(credentials);
  const second = await login(credentials);
  const user = await login(person);
  assert.equal((await get("")).status,401);
  assert.equal((await get("",user)).status,403);
  assert.equal((await get("days=500",admin)).status,400);
  assert.equal((await get("view=members&sort=bad",admin)).status,400);
  const summary = await (await get("days=14",admin)).json();
  assert.equal(summary.series.length,14);
  assert.equal(summary.series.at(-1).signups,2);
  assert.equal(summary.sessions,3);
  const list = await (await get("view=members&filter=member&sort=joined",admin)).json();
  assert.equal(list.count,1);
  assert.equal(list.members[0].username, person.username);
  assert.ok(list.members[0].last_login && list.members[0].registered_at);
  assert.equal(list.members[0].sessions,1);
  assert.doesNotMatch(JSON.stringify(list), /password|salt|token_hash|client_id_hash/);
  assert.equal((await post("admin/revoke",person,user)).status,403);
  assert.equal((await post("admin/revoke",person,admin,"")).status,403);
  assert.equal((await post("admin/revoke",credentials,admin)).status,403);
  assert.deepEqual(await (await post("admin/revoke",{username:person.username},admin)).json(),{removed:1});
  assert.equal((await get("",user)).status,401);
  const change = {current:credentials.password,next:"new-password-test-123"};
  assert.equal((await post("admin/password",{...change,current:"bad"},admin)).status,400);
  assert.equal((await post("admin/password",{...change,next:"short"},admin)).status,400);
  assert.deepEqual(await (await post("admin/password",change,admin)).json(),{removed:2});
  for (const cookie of [admin,second]) assert.equal((await get("",cookie)).status,401);
  assert.equal((await post("login",credentials)).status,401);
  const updated = await login({...credentials,password:change.next});
  const log = await (await get("view=security",updated)).json();
  assert.deepEqual(log.events.map(e=>e.action),["password","revoke"]);
  assert.doesNotMatch(JSON.stringify(log),/new-password-test-123/);
});

test("세션 종료 시 해당 회원의 매칭 대기만 바로 취소하고 진행 중인 채팅은 유지한다", {timeout:20000}, async t => {
  const app = await startServer(t);
  const post = (path, body, cookie="") => fetch(app.url + "/api/auth/" + path, {
    method:"POST", headers:{"Content-Type":"application/json", cookie, "X-Flow-Admin":"1"}, body:JSON.stringify(body),
  });
  const login = async username => {
    const response = await post("login", {username, password:"only-for-testing"});
    const cookie = response.headers.get("set-cookie").split(";")[0];
    const me = await (await fetch(app.url + "/api/auth/me", {headers:{cookie}})).json();
    return {cookie, sessionId:me.sessionId};
  };
  for (const username of ["operator", "ordinary", "Chatting"]) await post("signup", {username, password:"only-for-testing"});
  app.store.database.exec("INSERT INTO administrators VALUES ('operator')");
  const admin = await login("operator");
  const member = await login("ordinary");
  const talker = await login("chatting");
  const closed = client => once(client, "disconnect").then(([reason]) => reason);

  const talking = await connectClient(t, app.url);
  const partner = await connectClient(t, app.url);
  const matched = once(talking, "matched");
  await dispatch(app, talking, "join_queue", {cat:0, sessionId:talker.sessionId});
  await dispatch(app, partner, "join_queue");
  await matched;

  // 같은 브라우저 ID끼리는 매칭되지 않으므로 둘 다 대기열에 남는다.
  const auth = {clientId:randomUUID()};
  const waiting = await connectClient(t, app.url, {auth});
  const guest = await connectClient(t, app.url, {auth});
  await dispatch(app, waiting, "join_queue", {cat:1, sessionId:member.sessionId});
  await dispatch(app, guest, "join_queue", {cat:2});
  assert.equal(app.state.waitingQueue.size, 2);

  const kicked = closed(waiting);
  assert.deepEqual(await (await post("admin/revoke", {username:"ORDINARY"}, admin.cookie)).json(), {removed:1});
  assert.deepEqual([...app.state.waitingQueue], [guest.id]);
  assert.equal(await kicked, "io server disconnect");
  assert.equal((await post("admin/revoke", {username:"Chatting"}, admin.cookie)).status, 200);
  assert.ok(talking.connected && guest.connected);
  assert.equal(app.state.rooms.size, 1);

  // 종료된 세션으로는 다시 등록할 수 없다.
  const again = await connectClient(t, app.url);
  const refused = closed(again);
  again.emit("join_queue", {cat:1, sessionId:member.sessionId});
  assert.equal(await refused, "io server disconnect");
  assert.equal(app.state.waitingQueue.size, 1);

  // DB를 쓸 수 없어도 매칭은 계속된다.
  app.store.database.exec("ALTER TABLE sessions RENAME TO unavailable");
  const other = await connectClient(t, app.url);
  const met = once(other, "matched");
  other.emit("join_queue", {cat:3, sessionId:admin.sessionId});
  await met;
});

test("관리자 장기 통계와 회원 상세는 원문과 참여자 식별 정보를 포함하지 않는다", async t => {
  const app = await startServer(t);
  const db = app.store.database;
  const base = app.url + "/api/auth/";
  const post = (path, username) => fetch(base + path, {method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({username,password:"only-for-testing"})});
  for (const name of ["operator","player"]) await post("signup",name);
  db.exec(`INSERT INTO administrators VALUES ('operator');
    INSERT INTO cat_album VALUES ('player',0,10000,5,1);
    INSERT INTO achievement_secrets VALUES ('player','rapid');`);
  const login = async name => (await post("login",name)).headers.get("set-cookie").split(";")[0];
  const admin = await login("operator"), user = await login("player");
  const get = (params, cookie=admin) => fetch(base+"admin/dashboard?"+params,{headers:{cookie}});
  const {sessionId} = await (await fetch(base+"me",{headers:{cookie:user}})).json();
  const a = await connectClient(t,app.url), b = await connectClient(t,app.url);
  await dispatch(app,a,"join_queue",{sessionId});
  await dispatch(app,b,"join_queue");
  await dispatch(app,a,"send_message",{text:"private-body"});
  await dispatch(app,b,"game_action",{action:"invite",revision:0,kind:"tic"});
  await dispatch(app,a,"game_action",{action:"accept",revision:1});
  await dispatch(app,b,"game_action",{action:"resign",revision:2});
  await dispatch(app,b,"leave_room");
  const profile = await (await get("view=profile&user=player")).json();
  assert.equal(profile.usage.rooms,1);
  assert.equal(profile.usage.messages,1);
  assert.equal(profile.album[0].encounters,5);
  assert.ok(profile.titles.find(t=>t.id==="rapid").earned);
  assert.equal(profile.totals.find(g=>g.kind==="tic").wins,1);
  assert.doesNotMatch(JSON.stringify(profile), /private-body|session_hash|client_id_hash/);
  const overview = await (await get("days=365")).json();
  assert.equal(overview.series.length,365);
  assert.equal(overview.totals.find(g=>g.kind==="tic").losses,1);
  assert.equal(overview.series.at(-1).completed,1);
  assert.equal((await (await get("from=2024-01-01&to=2024-12-31")).json()).series.length,366);
  assert.equal((await get("from=2024-01-01&to=2025-01-01")).status,400);
  const archive = await (await get("view=archive&room=1")).json();
  assert.equal(archive.records[0].messages,1);
  assert.doesNotMatch(JSON.stringify(archive), /private-body|player|client_id_hash/);
  for (const params of ["view=profile&user=player","view=archive"]) assert.equal((await get(params,user)).status,403);
});
