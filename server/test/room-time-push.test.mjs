import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { ROOM_TIME_INTERVAL_MS, ROOM_DURATION_MS } from "../app.mjs";
import { USER_STATUS } from "../state.mjs";
import {
  startServer, connectClient, dispatch, flushClients, matchPair, recordEvents,
} from "./helpers.mjs";

const options = { timeout: 15000 };

async function setup(t, count = 2, serverOptions = {}) {
  const app = await startServer(t, serverOptions);
  const clients = await Promise.all(Array.from({ length: count }, () => connectClient(t, app.url)));
  return { app, clients };
}

test("시간은 matched 직후 전달되고 기본 5초 후 다시 전달된다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t);
  const order = [];
  first.on("matched", () => order.push("matched"));
  first.on("room_time", () => order.push("room_time"));
  const firstTime = once(first, "room_time");
  const secondTime = once(second, "room_time");
  await matchPair(app, first, second);
  const [[initial], [partnerInitial]] = await Promise.all([firstTime, secondTime]);
  assert.equal(ROOM_TIME_INTERVAL_MS, 5000);
  assert.deepEqual(order, ["matched", "room_time"]);
  assert.deepEqual(partnerInitial, initial);

  const [next] = await once(first, "room_time");
  assert.equal(next.expiresAt, initial.expiresAt);
  assert.ok(next.serverNow - initial.serverNow >= 4500);
  assert.ok(next.remainingMs < initial.remainingMs);
});

test("주기 전송은 두 사용자에게 같은 값을 보내고 실제 서버 시각으로 남은 시간을 계산한다", options, async (t) => {
  let currentTime = 1_800_000_000_000;
  const { app, clients: [first, second] } = await setup(t, 2, {
    now: () => currentTime, roomTimeIntervalMs: 50,
  });
  const initialTime = once(first, "room_time");
  await matchPair(app, first, second);
  const [initial] = await initialTime;
  for (const elapsed of [5000, 10000]) {
    const firstUpdate = once(first, "room_time");
    const secondUpdate = once(second, "room_time");
    currentTime = initial.startedAt + elapsed;
    const [[firstData], [secondData]] = await Promise.all([firstUpdate, secondUpdate]);
    assert.deepEqual(firstData, secondData);
    assert.equal(firstData.expiresAt, initial.expiresAt);
    assert.equal(firstData.serverNow, currentTime);
    assert.equal(firstData.remainingMs, ROOM_DURATION_MS - elapsed);
  }
});

test("시간 전송은 현재 방의 두 사용자에게만 전달된다", options, async (t) => {
  let currentTime = 1_800_000_000_000;
  const { app, clients } = await setup(t, 5, { now: () => currentTime, roomTimeIntervalMs: 50 });
  const [first, second, third, fourth, outsider] = clients;
  const updates = clients.map((client) => recordEvents(client, "room_time"));
  await matchPair(app, first, second);
  currentTime += 5000;
  await matchPair(app, third, fourth);
  await dispatch(app, outsider, "join_queue");
  await Promise.all([once(first, "room_time"), once(third, "room_time")]);
  await flushClients(app, ...clients);

  for (let index = 0; index < 4; index++) {
    const expected = app.state.rooms.get(app.state.users.get(clients[index].id).roomId).expiresAt;
    assert.ok(updates[index].length > 0);
    assert.ok(updates[index].every((data) => data.expiresAt === expected));
  }
  assert.equal(updates[4].length, 0);
  assert.notEqual(updates[0][0].expiresAt, updates[2][0].expiresAt);
});

for (const action of ["leave_room", "disconnect"]) {
  test(`${action} 후에는 이전 방의 시간 전송을 중단한다`, options, async (t) => {
    const { app, clients: [first, second, third, fourth] } = await setup(t, 4, { roomTimeIntervalMs: 50 });
    await matchPair(app, first, second);
    await matchPair(app, third, fourth);
    const updates = recordEvents(second, "room_time");
    const partnerLeft = once(second, "partner_left");
    if (action === "disconnect") {
      const disconnected = once(app.io.sockets.sockets.get(first.id), "disconnect");
      first.disconnect();
      await disconnected;
    } else {
      await dispatch(app, first, "leave_room");
    }
    await partnerLeft;
    await flushClients(app, second);
    const countAfterClose = updates.length;
    // 살아 있는 다른 방의 두 번 전송을 기준으로 종료된 방이 조용한지 검사한다.
    await once(third, "room_time");
    await once(third, "room_time");
    await flushClients(app, second);
    assert.equal(updates.length, countAfterClose);
    assert.equal(app.state.users.get(second.id).status, USER_STATUS.IDLE);
  });
}

test("주기 전송 중 만료를 감지하면 종료하고 재매칭 후 이전 시간을 보내지 않는다", options, async (t) => {
  let currentTime = 1_800_000_000_000;
  const { app, clients: [first, second] } = await setup(t, 2, {
    now: () => currentTime, roomTimeIntervalMs: 50,
  });
  const initialTime = once(first, "room_time");
  await matchPair(app, first, second);
  const [initial] = await initialTime;
  const firstExpired = once(first, "room_expired");
  const secondExpired = once(second, "room_expired");
  currentTime = initial.expiresAt;
  await Promise.all([firstExpired, secondExpired]);
  assert.equal(app.state.rooms.size, 0);
  assert.equal(app.store.database.prepare("SELECT ended_at FROM rooms").get().ended_at, currentTime);

  const updates = recordEvents(first, "room_time");
  await matchPair(app, first, second);
  await once(first, "room_time");
  await once(first, "room_time");
  assert.ok(updates.length >= 2);
  assert.ok(updates.every((data) => data.expiresAt === currentTime + ROOM_DURATION_MS));
});
