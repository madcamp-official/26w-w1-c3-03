import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import titles from "../titles.json" with { type: "json" };
import { startServer, connectClient, dispatch, flushClients, matchPair, recordEvents } from "./helpers.mjs";

async function setup(t, size = 2) {
  const app = await startServer(t);
  const clients = await Promise.all(Array.from({ length: size }, () => connectClient(t, app.url)));
  const events = clients.map(client => recordEvents(client, "partner_title"));
  const change = (client, id) => dispatch(app, client, "set_title", id);
  const flush = () => flushClients(app, ...clients);
  return { app, clients, events, change, flush };
}

test("대기 중 변경한 마지막 칭호로 매칭하고 해제도 전달한다", async t => {
  const { app, clients: [a, b], change } = await setup(t);
  for (const id of ["rapid", null]) {
    const matched = once(b, "matched");
    await dispatch(app, a, "join_queue", { title: "first" });
    await change(a, "explore");
    await change(a, id);
    await dispatch(app, b, "join_queue");
    assert.equal((await matched)[0].partnerTitle, id ? titles[id] : undefined);
    await dispatch(app, a, "leave_room");
  }
});

test("모든 칭호를 연속 변경하고 반복 해제해도 상대만 순서대로 받는다", async t => {
  const { app, clients: [a, b], events, change, flush } = await setup(t);
  await matchPair(app, a, b);
  const expected = [];
  for (let i = 0; i < 5; i++) {
    for (const [id, name] of Object.entries(titles)) {
      a.emit("set_title", id);
      a.emit("set_title", id);
      expected.push(name);
    }
    a.emit("set_title", null);
    expected.push(null);
  }
  await dispatch(app, a, "typing", false);
  await change(a, null);
  await flush();
  assert.deepEqual(events, [[], expected]);
});

test("잘못된 칭호는 현재 장착을 지우거나 임의 문구를 노출하지 않는다", async t => {
  const { app, clients: [a, b], events, change, flush } = await setup(t);
  await matchPair(app, a, b);
  await change(a, "first");
  for (const id of ["", "없는 칭호", "__proto__", "constructor", {}, false, ["rapid"], 12]) await change(a, id);
  await change(a, "first");
  await flush();
  assert.deepEqual(events, [[], [titles.first]]);
});

test("두 방에서 동시에 바꿔도 다른 방과 이전 상대에게 전달되지 않는다", async t => {
  const { app, clients: [a, b, c, d], events, change, flush } = await setup(t, 4);
  await matchPair(app, a, b);
  await matchPair(app, c, d);
  await Promise.all([change(a, "explore"), change(b, "rapid"), change(c, "first")]);
  await dispatch(app, a, "leave_room");
  await change(a, "night");
  await dispatch(app, c, "leave_room");
  const [, info] = await matchPair(app, a, c);
  assert.equal(info.partnerTitle, undefined);
  await change(a, "night");
  await flush();
  assert.deepEqual(events, [[titles.rapid], [titles.explore], [titles.night], [titles.first]]);
});

test("게임 진행 중 변경과 해제가 게임 상태나 채팅 시계를 바꾸지 않는다", async t => {
  const { app, clients: [a, b], events, change, flush } = await setup(t);
  await matchPair(app, a, b);
  await dispatch(app, a, "game_action", { action: "invite", kind: "tic", revision: 0 });
  await dispatch(app, b, "game_action", { action: "accept", revision: 1 });
  const [room] = app.state.rooms.values();
  const before = room.game.view(0);
  assert.equal(before.phase, "play");
  const end = room.expiresAt;
  await change(b, "explore");
  await change(b, null);
  await flush();
  assert.deepEqual(events, [[titles.explore, null], []]);
  assert.equal(room.game.view(0).revision, before.revision);
  assert.equal(room.expiresAt, end);
});
