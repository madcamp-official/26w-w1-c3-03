import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { ROOM_DURATION_MS } from "../app.mjs";
import { USER_STATUS } from "../state.mjs";
import {
  startServer, connectClient, dispatch, flushClients, matchPair, recordEvents,
} from "./helpers.mjs";

const options = { timeout: 10000 };
const requestTime = (client, ...args) => client.timeout(2000).emitWithAck("get_room_time", ...args);

async function setup(t, serverOptions = {}, count = 2) {
  const app = await startServer(t, serverOptions);
  const clients = await Promise.all(Array.from({ length: count }, () => connectClient(t, app.url)));
  return { app, clients };
}

test("두 사용자에게 같은 유지 시간 기준의 만료 시각을 반환하고 재조회해도 연장하지 않는다", options, async (t) => {
  let currentTime = 1_800_000_000_000;
  const { app, clients: [first, second] } = await setup(t, { now: () => currentTime });
  await matchPair(app, first, second);
  const firstResult = await requestTime(first);
  const secondResult = await requestTime(second);
  assert.deepEqual(firstResult, {
    ok: true,
    data: {
      startedAt: currentTime, expiresAt: currentTime + ROOM_DURATION_MS,
      serverNow: currentTime, remainingMs: ROOM_DURATION_MS,
    },
  });
  assert.deepEqual(secondResult, firstResult);

  currentTime += 25_000;
  const later = await requestTime(first);
  assert.equal(later.data.expiresAt, firstResult.data.expiresAt);
  assert.equal(later.data.remainingMs, ROOM_DURATION_MS - 25_000);
  assert.equal(later.data.serverNow, currentTime);
});

test("미매칭·대기·퇴장 후 조회는 NOT_IN_ROOM을 반환한다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t);
  const expected = { ok: false, error: { code: "NOT_IN_ROOM" } };
  assert.deepEqual(await requestTime(first), expected);
  await dispatch(app, first, "join_queue");
  assert.deepEqual(await requestTime(first), expected);
  await matchPair(app, first, second);
  await dispatch(app, first, "leave_room");
  assert.deepEqual(await requestTime(first), expected);
  assert.deepEqual(await requestTime(second), expected);
});

test("방 ID를 지정한 조회는 거절하고 현재 방의 시간만 반환한다", options, async (t) => {
  let currentTime = 1_800_000_000_000;
  const { app, clients: [first, second, third, fourth, outsider] } = await setup(t, { now: () => currentTime }, 5);
  await matchPair(app, first, second);
  currentTime += 5_000;
  await matchPair(app, third, fourth);
  const otherRoomId = app.state.users.get(third.id).roomId;
  const invalid = { ok: false, error: { code: "INVALID_REQUEST" } };
  assert.deepEqual(await requestTime(first, { roomId: otherRoomId }), invalid);
  assert.deepEqual(await requestTime(outsider, otherRoomId), invalid);
  assert.deepEqual(await requestTime(outsider), { ok: false, error: { code: "NOT_IN_ROOM" } });
  const own = await requestTime(first);
  const other = await requestTime(third);
  assert.equal(other.data.expiresAt - own.data.expiresAt, 5_000);
});

test("콜백이 없는 잘못된 조회가 서버 상태를 변경하거나 서버를 중단시키지 않는다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t);
  await matchPair(app, first, second);
  await dispatch(app, first, "get_room_time");
  await dispatch(app, first, "get_room_time", null);
  await dispatch(app, first, "get_room_time", { roomId: "other" });
  assert.equal((await requestTime(first)).ok, true);
  assert.equal(app.state.rooms.size, 1);
});

test("만료 경계의 조회는 0을 반환하고 두 사용자에게 한 번만 만료를 알린다", options, async (t) => {
  let currentTime = 1_800_000_000_000;
  const { app, clients: [first, second] } = await setup(t, { now: () => currentTime });
  await matchPair(app, first, second);
  const firstExpired = recordEvents(first, "room_expired");
  const secondExpired = recordEvents(second, "room_expired");
  const previous = await requestTime(first);
  currentTime = previous.data.expiresAt;
  const expired = await requestTime(first);
  assert.equal(expired.ok, true);
  assert.equal(expired.data.remainingMs, 0);
  await dispatch(app, first, "leave_room");
  await flushClients(app, first, second);

  assert.equal(firstExpired.length, 1);
  assert.equal(secondExpired.length, 1);
  assert.equal(app.state.rooms.size, 0);
  assert.equal(app.store.database.prepare("SELECT ended_at FROM rooms").get().ended_at, currentTime);
  for (const client of [first, second]) {
    assert.deepEqual(app.state.users.get(client.id), { status: USER_STATUS.IDLE, roomId: null });
    assert.deepEqual(await requestTime(client), { ok: false, error: { code: "NOT_IN_ROOM" } });
  }
  await matchPair(app, first, second);
  assert.equal((await requestTime(first)).data.expiresAt, currentTime + ROOM_DURATION_MS);
});

test("타이머 콜백 전이라도 만료된 메시지는 저장·전달하지 않는다", options, async (t) => {
  let currentTime = 1_800_000_000_000;
  const { app, clients: [first, second] } = await setup(t, { now: () => currentTime });
  await matchPair(app, first, second);
  const firstMessages = recordEvents(first, "new_message");
  const secondMessages = recordEvents(second, "new_message");
  const firstExpired = once(first, "room_expired");
  const secondExpired = once(second, "room_expired");
  currentTime += ROOM_DURATION_MS;
  await dispatch(app, first, "send_message", { text: "만료 후 전송" });
  await Promise.all([firstExpired, secondExpired]);
  await flushClients(app, first, second);

  assert.equal(firstMessages.length + secondMessages.length, 0);
  assert.equal(app.store.database.prepare("SELECT count(*) AS count FROM messages").get().count, 0);
});

test("DB 저장 중 만료되어도 메시지를 화면으로 전달하지 않는다", options, async (t) => {
  let currentTime = 1_800_000_000_000;
  const { app, clients: [first, second] } = await setup(t, { now: () => currentTime });
  await matchPair(app, first, second);
  const save = app.store.saveMessage.bind(app.store);
  t.mock.method(app.store, "saveMessage", (...args) => {
    const result = save(...args);
    currentTime += ROOM_DURATION_MS;
    return result;
  });
  const messages = recordEvents(second, "new_message");
  const expired = once(second, "room_expired");
  await dispatch(app, first, "send_message", { text: "처리 중 만료" });
  await expired;
  await flushClients(app, second);

  assert.equal(messages.length, 0);
  assert.equal(app.state.rooms.size, 0);
});

test("요청이 없어도 서버 타이머가 방을 종료하고 종료 시각을 저장한다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t, { roomDurationMs: 1000 });
  const firstExpired = once(first, "room_expired");
  const secondExpired = once(second, "room_expired");
  await matchPair(app, first, second);
  await Promise.all([firstExpired, secondExpired]);

  assert.equal(app.state.rooms.size, 0);
  const savedRoom = app.store.database.prepare("SELECT started_at, ended_at FROM rooms").get();
  assert.equal(savedRoom.ended_at, savedRoom.started_at + 1000);
});
