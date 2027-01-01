import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

test("achievement totals are private, additive across devices and safe to retry", async t => {
  const { url } = await startServer(t);
  let cookie = "";
  const post = (path, body) => fetch(url + "/api/auth/" + path, {
    method: "POST", headers: { "Content-Type": "application/json", cookie },
    body: JSON.stringify(body),
  });
  async function login(username, signup = true) {
    const credentials = { username, password: "achievement-test" };
    if (signup) assert.equal((await post("signup", credentials)).status, 201);
    const result = await post("login", credentials);
    assert.equal(result.status, 200);
    cookie = result.headers.get("set-cookie").split(";")[0];
  }
  const zero = { clicks: 0, wins: 0, spins: 0 };
  const device = { source: "1".repeat(32), clicks: 11, wins: 1, spins: 4 };
  const send = (progress, owner = "first_cat") => post("album", { owner, action: "achievements", progress });
  assert.equal((await send(device)).status, 401);
  await login("first_cat");
  for (const bad of [{ source: "" }, { clicks: -1 }, { spins: 1.5 }, { wins: "10" }]) {
    assert.equal((await send({ ...device, ...bad })).status, 400);
  }
  assert.deepEqual(await (await send(device)).json(), { clicks: 11, wins: 1, spins: 4 });
  await send({ ...device, clicks: 50 });
  await send({ ...device, wins: 2 });
  await send(device);
  const other = { ...zero, source: "b".repeat(32) };
  const total = { clicks: 50, wins: 2, spins: 5 };
  assert.deepEqual(await (await send({ ...other, spins: 1 })).json(), total);
  await post("logout", {});
  assert.equal((await send(device)).status, 401);
  await login("other_cat");
  assert.equal((await send(device)).status, 409);
  assert.deepEqual(await (await send(other, "other_cat")).json(), zero);
  await login("first_cat", false);
  assert.deepEqual(await (await send(other)).json(), total);
});
