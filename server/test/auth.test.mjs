import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

test("회원가입 비밀번호는 8~20자만 허용한다", async t => {
  const { url } = await startServer(t);
  for (const length of [7, 8, 20, 21]) {
    const response = await fetch(url + "/api/auth/signup", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "cat_" + length, password: "x".repeat(length) }),
    });
    const valid = length === 8 || length === 20;
    assert.equal(response.status, valid ? 201 : 400);
    if (!valid) assert.equal((await response.json()).error, "비밀번호는 8~20자로 입력해 주세요.");
  }
});

test("username signup, login and session lifecycle", async t => {
  const { url, store } = await startServer(t);
  const credentials = { username: "Cat_12", password: "test-password" };
  const post = (action, body, cookie = "") => fetch(url + "/api/auth/" + action, {
    method: "POST", headers: { "Content-Type": "application/json", cookie },
    body: JSON.stringify(body),
  });
  const me = async cookie => (await fetch(url + "/api/auth/me", { headers: { cookie } })).json();
  for (const username of ["abc", "cat@example.com", "a".repeat(21), "bad id", null]) {
    assert.equal((await post("signup", { ...credentials, username })).status, 400);
  }
  assert.equal((await post("signup", { ...credentials, password: "short" })).status, 400);
  assert.equal((await post("signup", credentials)).status, 201);
  const lower = { ...credentials, username: "cat_12" };
  assert.equal((await post("signup", lower)).status, 409);
  assert.equal((await post("login", { ...lower, password: "incorrect" })).status, 401);
  assert.equal((await post("login", { ...lower, username: "missing" })).status, 401);
  assert.deepEqual(await me(""), { username: null });
  const login = await post("login", lower);
  assert.equal(login.status, 200);
  const header = login.headers.get("set-cookie");
  assert.match(header, /HttpOnly/);
  const cookie = header.split(";")[0];
  const session = await me(cookie);
  assert.equal(session.username, credentials.username);
  assert.match(session.sessionId, /^[0-9a-f]{64}$/);
  assert.ok(!cookie.includes(session.sessionId));
  assert.equal((await post("logout", {}, cookie)).status, 200);
  assert.deepEqual(await me(cookie), { username: null });
  const next = await post("login", credentials);
  store.database.exec("UPDATE sessions SET expires_at = 0");
  assert.deepEqual(await me(next.headers.get("set-cookie").split(";")[0]), { username: null });
});
