import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { USER_STATUS } from "../state.mjs";
import { startServer, connectClient } from "./helpers.mjs";

test("HTTP 서버가 실행된다", { timeout: 5000 }, async (t) => {
  const { url } = await startServer(t);
  const response = await fetch(url, { headers: { Connection: "close" } });

  assert.equal(response.status, 200);
  assert.equal(await response.text(), "Campfire server");
});

test("두 연결을 별도 사용자로 등록한다", { timeout: 5000 }, async (t) => {
  const { url, state } = await startServer(t);
  const [first, second] = await Promise.all([
    connectClient(t, url),
    connectClient(t, url),
  ]);

  assert.notEqual(first.id, second.id);
  assert.equal(state.users.size, 2);
  for (const client of [first, second]) {
    assert.deepEqual(state.users.get(client.id), {
      status: USER_STATUS.IDLE,
      roomId: null,
    });
  }
});

test("연결이 끊기면 사용자를 제거한다", { timeout: 5000 }, async (t) => {
  const { url, io, state } = await startServer(t);
  const client = await connectClient(t, url);
  const userId = client.id;
  const disconnected = once(io.sockets.sockets.get(userId), "disconnect");

  client.disconnect();
  await disconnected;

  assert.equal(state.users.has(userId), false);
  assert.equal(io.sockets.sockets.size, 0);
});
