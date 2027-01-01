import assert from "node:assert/strict";
import { test } from "node:test";
import { createGame } from "../game.mjs";
import { createChatClock } from "../chatClock.mjs";
import { startServer, connectClient, dispatch, flushClients, matchPair, recordEvents } from "./helpers.mjs";

test("기존 만료 시각을 넘어 재대결해도 남은 밀리초만 차감한다", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  let expired = 0;
  const clock = createChatClock(Date.now(), () => expired++);
  t.mock.timers.tick(20123);
  for (const left of [94877, 89877, 84877]) {
    t.mock.timers.tick(5000);
    assert.equal(clock.sync(true, Date.now()), left);
    t.mock.timers.tick(180000);
    assert.equal(clock.sync(true, Date.now()), left);
    assert.equal(clock.sync(false, Date.now()), left);
    assert.equal(clock.expiresAt, Date.now() + left);
  }
  t.mock.timers.tick(84876);
  assert.equal(expired, 0);
  t.mock.timers.tick(1);
  assert.equal(expired, 1);
});

test("초대 수락부터 승리·무승부·기권까지 양쪽의 채팅 시계를 멈춘다", { timeout: 10000 }, async t => {
  const app = await startServer(t);
  const clients = await Promise.all([connectClient(t, app.url), connectClient(t, app.url)]);
  const clocks = clients.map(client => {
    const values = [];
    client.on("game_state", (_, ms) => values.push(ms));
    return values;
  });
  const expired = clients.map(client => recordEvents(client, "room_expired"));
  const messages = recordEvents(clients[1], "new_message");
  await matchPair(app, ...clients);
  const [room] = app.state.rooms.values();
  let revision = 0;
  const send = (player, action, at, kind = "tic") => dispatch(app, clients[player], "game_action",
    { revision: revision++, action, kind, at });
  for (const moves of [[0,3,1,4,2], [0,1,2,4,3,5,7,6,8], []]) {
    await send(0, "invite", undefined, moves.length ? "tic" : "gomoku");
    const deadline = room.expiresAt;
    assert.ok(Number.isFinite(deadline));
    await send(1, "accept");
    assert.equal(room.expiresAt, Infinity);
    await flushClients(app, ...clients);
    const left = clocks[0].at(-1);
    assert.ok(left > 0 && left <= 120000);
    await dispatch(app, clients[0], "send_message", { text: "아직 대국 중" });
    if (!moves.length) await send(0, "resign");
    for (const [index, at] of moves.entries()) await send(index % 2, "move", at);
    await flushClients(app, ...clients);
    assert.ok(Number.isFinite(room.expiresAt) && room.expiresAt >= deadline);
    assert.deepEqual(clocks[0], clocks[1]);
    assert.equal(clocks[0].at(-1), left);
    assert.equal(clocks[0].at(-2), left);
    assert.deepEqual(expired, [[], []]);
  }
  assert.equal(messages.length, 3);
});

test("채팅과 게임 동시 진행, 초대 경쟁, 착수 동기화 및 재매칭 초기화", { timeout: 10000 }, async t => {
  const app = await startServer(t);
  const [a,b,c] = await Promise.all(Array.from({ length: 3 }, () => connectClient(t, app.url)));
  await matchPair(app, a, b);
  const [left,right,other] = [a,b,c].map(client => recordEvents(client, "game_state"));
  const messages = recordEvents(b, "new_message");
  const send = (client, revision, action, at) =>
    dispatch(app, client, "game_action", { revision, action, kind: "tic", at });
  await send(a, 0, "invite");
  await send(b, 0, "invite");
  await send(a, 1, "accept");
  await send(b, 1, "accept");
  await send(b, 2, "move", 0);
  await send(a, 2, "move", 0);
  await send(b, 3, "move", 0);
  await dispatch(app, a, "send_message", { text: "한 수 뒀어!" });
  await send(b, 3, "move", 1);
  await send(a, 4, "move", 4);
  await send(b, 5, "move", 2);
  await send(a, 6, "move", 8);
  await send(b, 7, "move", 7);
  await flushClients(app, a,b,c);
  assert.equal(messages[0].text, "한 수 뒀어!");
  assert.equal(left.length, 7);
  assert.equal(right.length, 7);
  assert.equal(other.length, 0);
  assert.equal(left.at(-1).mine, 1);
  assert.equal(right.at(-1).mine, 2);
  assert.equal(right.at(-1).winner, 1);
  assert.deepEqual(right.at(-1).board, left.at(-1).board);
  await send(b, 7, "invite");
  await send(a, 8, "accept");
  await flushClients(app, a,b);
  assert.equal(left.at(-1).mine, 2);
  assert.ok(left.at(-1).board.every(v => !v));
  await dispatch(app, b, "leave_room");
  await matchPair(app, a, c);
  await send(c, 0, "invite");
  await flushClients(app, a,c);
  assert.equal(left.at(-1).revision, 1);
  assert.equal(other.at(-1).phase, "invite");
});

function start(kind) {
  const game = createGame();
  const act = (player, action, at) => game.update(player, { action, at, kind, revision: game.view(player).revision });
  assert.ok(act(0, "invite"));
  assert.ok(act(1, "accept"));
  return { game, act };
}

test("오목 네 방향과 줄 경계, 잘못된 좌표", () => {
  for (const step of [1,15,16,14]) {
    const { game, act } = start("gomoku");
    for (const at of [-1,225,1.2,"2",null]) assert.equal(act(0, "move", at), false);
    for (const i of [0,1,3,4,2]) {
      assert.ok(act(0, "move", 37 + i * step));
      if (i !== 2) assert.ok(act(1, "move", i));
    }
    assert.equal(game.view(0).winner, 1);
    assert.equal(game.view(0).line.length, 5);
  }
  const { game, act } = start("gomoku");
  [13,60,14,61,15,62,16,63,17].forEach((at,i) => assert.ok(act(i%2, "move", at)));
  assert.equal(game.view(0).phase, "play");
  assert.ok(act(0, "resign"));
  assert.equal(game.view(0).winner, 2);
});

test("틱택토 무승부 후 초대 거절 및 취소", () => {
  const { game, act } = start("tic");
  [0,1,2,4,3,5,7,6,8].forEach((at,i) => assert.ok(act(i%2, "move", at)));
  assert.equal(game.view(0).winner, 0);
  assert.ok(act(0, "invite"));
  assert.ok(act(1, "cancel"));
  assert.equal(game.view(0).reason, "decline");
  assert.ok(act(1, "invite"));
  assert.ok(act(1, "cancel"));
  assert.equal(game.view(0).reason, "cancel");
});
