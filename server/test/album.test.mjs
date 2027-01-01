import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import catalog from "../catalog.json" with { type: "json" };

test("guest album merges once, survives logout and stays private to the account", async t => {
  const { url } = await startServer(t);
  let cookie = "";
  const post = (path, body) => fetch(url + "/api/auth/" + path, {
    method: "POST", headers: { "Content-Type": "application/json", cookie },
    body: JSON.stringify(body),
  });
  async function login(username, signup = false) {
    const credentials = { username, password: "album-test-only" };
    if (signup) assert.equal((await post("signup", credentials)).status, 201);
    const response = await post("login", credentials);
    assert.equal(response.status, 200);
    cookie = response.headers.get("set-cookie").split(";")[0];
  }
  const empty = catalog.cats.map(() => null);
  const guest = [...empty];
  guest[0] = { first: 1000, count: 2, unread: true };
  const owner = "cat_one";
  const load = { owner, action: "load", guest };
  async function album(body) {
    const response = await post("album", { owner, ...body });
    assert.equal(response.status, 200);
    return (await response.json()).entries;
  }
  assert.equal((await post("album", load)).status, 401);
  await login(owner, true);
  assert.deepEqual(await album(load), guest);
  assert.deepEqual(await album(load), guest);
  await album({ action: "read", cat: 0 });
  await album({ action: "meet", cat: 0 });
  const second = [...empty];
  second[0] = { first: 500, count: 3, unread: true };
  second[1] = { first: 900, count: 1, unread: false };
  const merged = await album({ action: "load", guest: second });
  assert.deepEqual(merged[0], { first: 500, count: 6, unread: false });
  assert.deepEqual(merged[1], second[1]);
  assert.equal((await post("album", { owner, action: "meet", cat: empty.length })).status, 400);
  assert.equal((await post("album", { ...load, guest: [{ count: -1 }, ...empty.slice(1)] })).status, 400);
  assert.equal((await post("logout", {})).status, 200);
  assert.equal((await post("album", load)).status, 401);
  await login("cat_two", true);
  assert.equal((await post("album", load)).status, 409);
  assert.deepEqual(await album({ ...load, owner: "cat_two", guest: empty }), empty);
  await login("CAT_ONE");
  assert.deepEqual(await album({ ...load, guest: empty }), merged);
  const firstSession = cookie;
  cookie = "";
  await login(owner);
  const next = await album({ action: "meet", cat: 1 });
  assert.equal(next[1].count, 2);
  await post("logout", {});
  cookie = firstSession;
  assert.deepEqual(await album({ ...load, guest: empty }), next);
});
