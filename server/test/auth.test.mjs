import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { createChatStore } from "../db/store.mjs";
import { SESSION_COOKIE } from "../auth/config.mjs";
import { verifyPassword } from "../auth/passwords.mjs";
import { hashSessionToken } from "../auth/service.mjs";
import { startServer, connectClient, matchPair } from "./helpers.mjs";

const options = { timeout: 20000 };
const PWD = "a long test password 123!";
const account = { id: "test_user", pwd: PWD };

async function setup(t, serverOptions = {}) {
  const errors = [];
  const app = await startServer(t, {
    logger: { error: (line) => errors.push(line) }, ...serverOptions,
  });
  return { app, db: app.store.database, errors };
}

async function request(app, path, { method = "POST", payload, cookie, raw, headers = {} } = {}) {
  const response = await fetch(`${app.url}/api/auth/${path}`, {
    method,
    headers: {
      Connection: "close", ...(payload !== undefined || raw !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}), ...headers,
    },
    body: raw ?? (payload !== undefined ? JSON.stringify(payload) : undefined),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    headers: response.headers,
    cookie: response.headers.get("set-cookie")?.split(";")[0],
  };
}

const signup = (app, payload = account) => request(app, "signup", { payload });
const login = (app, payload = account, cookie) => request(app, "login", { payload, cookie });
const me = (app, cookie) => request(app, "me", { method: "GET", cookie });

test("회원가입은 최소 회원 정보와 salted password hash만 저장한다", options, async (t) => {
  const { app, db } = await setup(t);
  const first = await signup(app, { ...account, achievements: 999, chatCount: 999 });
  const second = await signup(app, { id: "another_user", pwd: PWD });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.deepEqual(Object.keys(first.body.user).sort(), ["createdAt", "id", "lastLoginAt", "userId"]);
  assert.equal(first.body.user.lastLoginAt, null);
  assert.equal(first.cookie, undefined);
  const rows = db.prepare("SELECT * FROM users ORDER BY id").all();
  assert.ok(rows.every((row) => row.password_hash.startsWith("scrypt$")));
  assert.notEqual(rows[0].password_hash, rows[1].password_hash);
  assert.equal(await verifyPassword(PWD, rows[0].password_hash), true);
  assert.equal(JSON.stringify(rows).includes(PWD), false);
  assert.equal(JSON.stringify(first.body).includes(rows[0].password_hash), false);
  assert.equal(rows[0].achievements, undefined);
  assert.equal(rows[0].chatCount, undefined);
});

test("ID의 공백과 대소문자를 정규화하고 중복 가입을 거절한다", options, async (t) => {
  const { app, db } = await setup(t);
  const first = await signup(app, { id: "  Mixed_User  ", pwd: PWD });
  const second = await signup(app, { id: "MIXED_USER", pwd: PWD });
  assert.equal(first.body.user.id, "mixed_user");
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, "ID_ALREADY_EXISTS");
  assert.equal(db.prepare("SELECT count(*) AS count FROM users").get().count, 1);
});

test("HTTPS 배포 origin에서 가입·로그인·내 정보·로그아웃 API가 정적 화면과 별도로 동작한다", options, async (t) => {
  const origin = "https://flowcat.duckdns.org";
  const { app } = await setup(t, { authOptions: { allowedOrigin: origin } });
  const headers = { Origin: origin, "Sec-Fetch-Site": "same-origin" };
  assert.equal((await me(app)).status, 401);
  assert.equal((await request(app, "signup", { payload: account, headers })).status, 201);
  const signedIn = await request(app, "login", { payload: account, headers });
  assert.equal(signedIn.status, 200);
  assert.match(signedIn.headers.get("set-cookie"), /; Secure/);
  const current = await me(app, signedIn.cookie);
  assert.equal(current.status, 200);
  assert.equal(current.body.user.userId, signedIn.body.user.userId);
  assert.equal((await request(app, "logout", { cookie: signedIn.cookie, headers })).status, 204);
  assert.equal((await me(app, signedIn.cookie)).status, 401);
  assert.equal(app.state.rooms.size, 0);
});

test("동시에 같은 ID로 가입해도 한 명만 등록된다", options, async (t) => {
  const { app, db } = await setup(t);
  const results = await Promise.all([signup(app), signup(app)]);
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  assert.equal(db.prepare("SELECT count(*) AS count FROM users").get().count, 1);
});

test("입력 타입·ID 규칙·비밀번호 길이를 검사하고 비밀번호 공백은 보존한다", options, async (t) => {
  const { app, db } = await setup(t);
  for (const payload of [null, [], {}, { id: 1, pwd: PWD }, { id: "ab", pwd: PWD },
    { id: "bad space", pwd: PWD }, { id: "good_id", pwd: "short" },
    { id: "good_id", pwd: "abc123" }, { id: "good_id", pwd: "abc1234" },
    { id: "good_id", pwd: "a".repeat(129) }]) {
    assert.equal((await signup(app, payload)).status, 400);
  }
  const minimum = { id: "eight_char_user", pwd: "abc12345" };
  assert.equal((await signup(app, minimum)).status, 201);
  assert.equal((await login(app, minimum)).status, 200);
  const padded = { id: "space_user", pwd: ` ${PWD} ` };
  assert.equal((await signup(app, padded)).status, 201);
  assert.equal((await login(app, padded)).status, 200);
  assert.equal((await login(app, { id: padded.id, pwd: PWD })).status, 401);
  assert.equal(db.prepare("SELECT count(*) AS count FROM users").get().count, 2);
});

test("로그인은 최근 로그인 시각과 해시된 세션을 저장하고 HttpOnly 쿠키를 발급한다", options, async (t) => {
  let timestamp = 1_800_000_000_000;
  const { app, db } = await setup(t, { now: () => timestamp, authOptions: { secureCookies: true } });
  await signup(app);
  timestamp += 1000;
  const result = await login(app, { id: "TEST_USER", pwd: PWD });
  assert.equal(result.status, 200);
  assert.equal(result.body.user.lastLoginAt, timestamp);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.match(result.headers.get("set-cookie"), /HttpOnly/);
  assert.match(result.headers.get("set-cookie"), /SameSite=Lax/);
  assert.match(result.headers.get("set-cookie"), /Secure/);
  const token = result.cookie.slice(SESSION_COOKIE.length + 1);
  const session = db.prepare("SELECT * FROM auth_sessions").get();
  assert.equal(session.token_hash, hashSessionToken(token));
  assert.notEqual(session.token_hash, token);
  assert.equal(JSON.stringify(result.body).includes(token), false);
  const current = await me(app, result.cookie);
  assert.equal(current.status, 200);
  assert.equal(current.body.user.userId, result.body.user.userId);
});

test("없는 ID와 틀린 비밀번호는 같은 오류를 반환하고 로그인 정보를 갱신하지 않는다", options, async (t) => {
  const { app, db } = await setup(t);
  await signup(app);
  const wrong = await login(app, { id: account.id, pwd: "wrong password" });
  const unknown = await login(app, { id: "missing_user", pwd: PWD });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.body, unknown.body);
  assert.equal(db.prepare("SELECT last_login_at FROM users").get().last_login_at, null);
  assert.equal(db.prepare("SELECT count(*) AS count FROM auth_sessions").get().count, 0);
  assert.equal((await me(app)).status, 401);
});

test("세션 만료와 로그인 시 세션 교체를 적용한다", options, async (t) => {
  let timestamp = 1_800_000_000_000;
  const { app, db } = await setup(t, { now: () => timestamp, authOptions: { sessionTtlMs: 1000 } });
  await signup(app);
  const first = await login(app);
  const second = await login(app, account, first.cookie);
  assert.notEqual(first.cookie, second.cookie);
  assert.equal((await me(app, first.cookie)).status, 401);
  assert.equal((await me(app, second.cookie)).status, 200);
  assert.equal(db.prepare("SELECT count(*) AS count FROM auth_sessions").get().count, 1);
  timestamp += 1000;
  assert.equal((await me(app, second.cookie)).status, 401);
});

test("로그아웃은 세션·쿠키를 제거하고 로그인한 소켓의 방을 종료한다", options, async (t) => {
  const { app, db } = await setup(t);
  await signup(app);
  const signedIn = await login(app);
  const member = await connectClient(t, app.url, { extraHeaders: { Cookie: signedIn.cookie } });
  const guest = await connectClient(t, app.url);
  await matchPair(app, member, guest);
  const rows = db.prepare("SELECT user_id FROM participants ORDER BY id").all();
  assert.equal(rows[0].user_id, signedIn.body.user.userId);
  assert.equal(rows[1].user_id, null);
  const disconnected = once(member, "disconnect");
  const partnerLeft = once(guest, "partner_left");
  const loggedOut = await request(app, "logout", { cookie: signedIn.cookie });
  await Promise.all([disconnected, partnerLeft]);
  assert.equal(loggedOut.status, 204);
  assert.match(loggedOut.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await me(app, signedIn.cookie)).status, 401);
  assert.equal(app.state.rooms.size, 0);
  assert.equal(db.prepare("SELECT count(*) AS count FROM auth_sessions").get().count, 0);
  assert.ok(db.prepare("SELECT ended_at FROM rooms").get().ended_at !== null);
  assert.equal((await request(app, "logout")).status, 204);
  await assert.rejects(connectClient(t, app.url, { extraHeaders: { Cookie: signedIn.cookie } }), /UNAUTHORIZED/);
});

test("클라이언트가 임의로 넘긴 회원 ID를 대화 참여자로 저장하지 않는다", options, async (t) => {
  const { app, db } = await setup(t);
  const registered = await signup(app);
  const first = await connectClient(t, app.url, { auth: { userId: registered.body.user.userId } });
  const second = await connectClient(t, app.url);
  await matchPair(app, first, second);
  assert.ok(db.prepare("SELECT user_id FROM participants").all().every((row) => row.user_id === null));
});

test("세션이 만료되면 로그인한 소켓도 종료하고 상대방에게 알린다", options, async (t) => {
  const { app } = await setup(t, { authOptions: { sessionTtlMs: 1000 } });
  await signup(app);
  const signedIn = await login(app);
  const member = await connectClient(t, app.url, { extraHeaders: { Cookie: signedIn.cookie } });
  const guest = await connectClient(t, app.url);
  const disconnected = once(member, "disconnect");
  const partnerLeft = once(guest, "partner_left");
  await matchPair(app, member, guest);
  await Promise.all([disconnected, partnerLeft]);
  assert.equal(app.state.rooms.size, 0);
  assert.equal((await me(app, signedIn.cookie)).status, 401);
});

test("중복·잘못된 형식·존재하지 않는 세션 쿠키로 회원 정보를 조회할 수 없다", options, async (t) => {
  const { app } = await setup(t);
  await signup(app);
  const signedIn = await login(app);
  for (const cookie of [
    `${signedIn.cookie}; ${signedIn.cookie}`,
    `${signedIn.cookie}=suffix`,
    `${SESSION_COOKIE}=${"a".repeat(43)}`,
  ]) {
    assert.equal((await me(app, cookie)).status, 401);
  }
});

test("다른 Origin과 JSON 외 본문, 큰 본문, 잘못된 JSON을 거절한다", options, async (t) => {
  const { app } = await setup(t);
  const crossOrigin = await request(app, "signup", { payload: account, headers: { Origin: "https://other.example" } });
  assert.equal(crossOrigin.status, 403);
  assert.equal((await request(app, "signup", { raw: "text", headers: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal((await request(app, "signup", { raw: "{" })).status, 400);
  assert.equal((await request(app, "signup", { raw: " ".repeat(5000) })).status, 413);
  assert.equal((await request(app, "unknown")).status, 404);
  const wrongMethod = await request(app, "login", { method: "GET" });
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get("allow"), "POST");
});

test("인증 요청 횟수를 제한하고 제한 시간이 지나면 다시 허용한다", options, async (t) => {
  let timestamp = 1_800_000_000_000;
  const { app } = await setup(t, { now: () => timestamp, authOptions: { rateMaxAttempts: 2, rateWindowMs: 1000 } });
  assert.equal((await login(app)).status, 401);
  assert.equal((await login(app)).status, 401);
  const limited = await login(app);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "1");
  timestamp += 1000;
  assert.equal((await login(app)).status, 401);
});

test("DB 쓰기 실패 시 회원가입·로그인은 실패하고 비밀번호를 로그에 남기지 않는다", options, async (t) => {
  const { app, db, errors } = await setup(t);
  db.exec(`CREATE TRIGGER fail_signup BEFORE INSERT ON users
    BEGIN SELECT RAISE(ABORT, 'PRIVATE_PASSWORD'); END;`);
  assert.equal((await signup(app)).status, 503);
  assert.equal(db.prepare("SELECT count(*) AS count FROM users").get().count, 0);
  db.exec("DROP TRIGGER fail_signup");
  assert.equal((await signup(app)).status, 201);
  db.exec(`CREATE TRIGGER fail_session BEFORE INSERT ON auth_sessions
    BEGIN SELECT RAISE(ABORT, 'PRIVATE_PASSWORD'); END;`);
  const failedLogin = await login(app);
  assert.equal(failedLogin.status, 503);
  assert.equal(failedLogin.cookie, undefined);
  assert.equal(db.prepare("SELECT last_login_at FROM users").get().last_login_at, null);
  assert.equal(db.prepare("SELECT count(*) AS count FROM auth_sessions").get().count, 0);
  assert.ok(errors.length > 0);
  assert.equal(errors.join("\n").includes(PWD), false);
  assert.equal(errors.join("\n").includes("PRIVATE_PASSWORD"), false);
});

test("기존 대화 DB를 마이그레이션하고 다시 열어도 기록을 보존한다", options, (t) => {
  const root = realpathSync(tmpdir());
  const directory = mkdtempSync(join(root, "campfire-auth-migration-"));
  t.after(() => {
    if (dirname(realpathSync(directory)) !== root) throw new Error("Unexpected temporary path");
    rmSync(directory, { recursive: true, force: true });
  });
  const path = join(directory, "legacy.sqlite");
  const legacy = new DatabaseSync(path);
  legacy.exec("PRAGMA foreign_keys = ON");
  legacy.exec(readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8"));
  legacy.prepare("INSERT INTO rooms (id, started_at, ended_at) VALUES (1, 1000, 2000)").run();
  legacy.prepare("INSERT INTO participants (room_id, client_id_hash, nickname) VALUES (1, ?, ?)").run("a".repeat(64), "기존 사용자");
  // 기존 메시지는 종료 전에 저장된 기록으로 구성한다.
  legacy.prepare("UPDATE rooms SET ended_at = NULL WHERE id = 1").run();
  legacy.prepare("INSERT INTO messages (room_id, participant_id, text, sent_at) VALUES (1, 1, ?, 1500)").run("보존할 기존 대화");
  legacy.prepare("UPDATE rooms SET ended_at = 2000 WHERE id = 1").run();
  legacy.close();

  for (let iteration = 0; iteration < 2; iteration++) {
    const store = createChatStore({ databasePath: path });
    try {
      assert.ok(store.database);
      assert.equal(store.database.prepare("SELECT text FROM messages").get().text, "보존할 기존 대화");
      assert.equal(store.database.prepare("SELECT user_id FROM participants").get().user_id, null);
      assert.equal(store.database.prepare("SELECT count(*) AS count FROM schema_migrations").get().count, 1);
      assert.equal(store.database.prepare("SELECT count(*) AS count FROM users").get().count, 0);
    } finally {
      store.close();
    }
  }
});
