import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { test } from "node:test";
import catalog from "../catalog.json" with { type: "json" };
import { createBalance } from "../balance.mjs";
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
    assert.equal(room.expiresAt, Infinity);
    await send(1, "accept");
    assert.equal(room.expiresAt, Infinity);
    await flushClients(app, ...clients);
    const left = clocks[0].at(-1);
    assert.ok(left > 0 && left <= 120000);
    await dispatch(app, clients[0], "send_message", { text: "아직 대국 중" });
    if (!moves.length) await send(0, "resign");
    if (moves.length) await delay(3050);
    for (const [index, at] of moves.entries()) await send(index % 2, "move", at);
    await flushClients(app, ...clients);
    assert.ok(Number.isFinite(room.expiresAt) && room.expiresAt > Date.now());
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
  await delay(3050);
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
      assert.ok(act(0, "move", 112 + i * step));
      if (i !== 2) assert.ok(act(1, "move", i));
    }
    assert.equal(game.view(0).winner, 1);
    assert.equal(game.view(0).line.length, 5);
  }
  const { game, act } = start("gomoku");
  [112,90,13,60,14,61,15,62,16,63,17].forEach((at,i) => assert.ok(act(i%2, "move", at)));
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

test("텔레파시 게임은 둘 다 고른 뒤에만 공개하고 다섯 문제 뒤에 끝난다", () => {
  const { game, act } = start("balance");
  const seen = new Set();
  for (let round = 1; round <= 5; round++) {
    const { revision, options } = game.view(0);
    seen.add(options.join());
    assert.equal(game.view(0).round, round);
    for (const at of [-1,2,0.5,"0",null,undefined]) assert.equal(act(0, "pick", at), false);
    assert.equal(act(0, "next"), false);
    assert.equal(act(0, "move", 0), false);
    // 상대가 먼저 골라도 같은 버전으로 보낸 선택을 받는다.
    assert.ok(game.update(0, { action: "pick", at: 1, revision }));
    assert.equal(act(0, "pick", 0), false);
    const hidden = game.view(1);
    assert.equal(hidden.partnerPicked, true);
    assert.equal(hidden.review, undefined);
    assert.equal("history" in hidden, false);
    assert.equal(hidden.partnerPick, null);
    assert.equal("picks" in hidden, false);
    assert.ok(game.update(1, { action: "pick", at: round % 2, revision }));
    assert.equal(game.view(0).partnerPick, round % 2);
    assert.equal(game.view(1).partnerPick, 1);
    // 둘이 함께 다음을 눌러도 한 문제만 넘어간다.
    assert.ok(game.update(1, { action: "next", revision }));
    assert.equal(game.update(0, { action: "next", revision }), false);
  }
  const result = game.view(0);
  assert.equal(result.phase, "over");
  assert.equal(result.answered, 5);
  assert.equal(result.matches, 3);
  assert.deepEqual(result.review.map(r => r.options.join()), [...seen]);
  assert.deepEqual(result.review.map(r => r.partnerPick), [1,0,1,0,1]);
  assert.deepEqual(game.view(1).review.map(r => r.myPick), [1,0,1,0,1]);
  assert.equal(seen.size, 5);

  // 다른 게임으로 바꾸면 이전 게임의 값이 남지 않는다.
  assert.ok(game.update(1, { action: "invite", kind: "tic", revision: result.revision }));
  assert.deepEqual(game.view(0), { phase: "invite", kind: "tic", mine: 2, revision: result.revision + 1 });
  assert.ok(act(0, "accept"));
  assert.equal(act(1, "pick", 0), false);
  assert.ok(act(1, "move", 0));
});

test("텔레파시 게임은 문제를 다시 채워도 한 게임에 같은 문제를 내지 않는다", () => {
  // 무작위로 뽑으므로 여러 방에서 반복해 확인한다.
  for (let room = 0; room < 200; room++) {
    const balance = createBalance();
    balance.start(); // 한 문제만 보고 그만두면 이후 게임 도중에 문제가 바닥난다.
    for (let count = 0; count < 30; count++) {
      let game = balance.start();
      const seen = new Set();
      while (game.phase !== "over") {
        seen.add(game.options.join());
        balance.pick(game, 0, 0);
        balance.pick(game, 1, 0);
        game = balance.next(game);
      }
      assert.equal(seen.size, 5);
    }
  }
});

test("텔레파시 게임 중에는 채팅 시계가 멈추고 그만두면 다시 흐른다", { timeout: 10000 }, async t => {
  const app = await startServer(t);
  const [a, b] = await Promise.all([connectClient(t, app.url), connectClient(t, app.url)]);
  await matchPair(app, a, b);
  const states = recordEvents(b, "game_state");
  const [room] = app.state.rooms.values();
  const send = (client, revision, action, at) =>
    dispatch(app, client, "game_action", { revision, action, kind: "balance", at });
  await send(a, 0, "invite");
  await send(b, 1, "accept");
  assert.equal(room.expiresAt, Infinity);
  await send(a, 2, "pick", 0);
  await flushClients(app, a, b);
  assert.equal(states.at(-1).partnerPicked, true);
  assert.equal(states.at(-1).partnerPick, null);
  await send(b, 2, "resign");
  await flushClients(app, a, b);
  assert.ok(Number.isFinite(room.expiresAt));
  assert.equal(states.at(-1).phase, "over");
  assert.equal(states.at(-1).answered, 0);
  assert.deepEqual(states.at(-1).review, []);
  assert.equal("winner" in states.at(-1), false);
});

test("반응은 게임 중과 결과 화면에서만 양쪽에 한 번씩 전달하고 저장하지 않는다", { timeout: 10000 }, async t => {
  const app = await startServer(t);
  const [a, b] = await Promise.all([connectClient(t, app.url), connectClient(t, app.url)]);
  await matchPair(app, a, b);
  const mine = recordEvents(a, "reaction");
  const theirs = recordEvents(b, "reaction");
  const messages = recordEvents(b, "new_message");
  const states = recordEvents(b, "game_state");
  const send = (client, revision, action, at) =>
    dispatch(app, client, "game_action", { revision, action, kind: "tic", at });

  await dispatch(app, a, "reaction", 0); // 게임 전
  await send(a, 0, "invite");
  await dispatch(app, a, "reaction", 0); // 초대 중
  await send(b, 1, "accept");
  for (const index of [-1, catalog.reactions.length, 1.5, "0", null, undefined, {}]) {
    await dispatch(app, a, "reaction", index);
  }
  await flushClients(app, a, b);
  assert.deepEqual([mine, theirs], [[], []]);

  await dispatch(app, a, "reaction", 2);
  await dispatch(app, a, "reaction", 3); // 연달아 보낸 반응은 무시한다.
  await flushClients(app, a, b);
  assert.deepEqual(mine, [{ sender: "me", index: 2 }]);
  assert.deepEqual(theirs, [{ sender: "partner", index: 2 }]);

  // 반응은 게임 버전을 올리지 않으므로 같은 버전으로 보낸 수를 받는다.
  await delay(3050);
  await send(a, 2, "move", 0);
  await send(b, 3, "resign");
  await dispatch(app, b, "reaction", catalog.reactions.length - 1);
  await flushClients(app, a, b);
  assert.equal(states.at(-1).phase, "over");
  assert.equal(states.at(-1).board[0], 1);
  assert.deepEqual(mine.at(-1), { sender: "partner", index: catalog.reactions.length - 1 });
  assert.deepEqual(theirs.at(-1), { sender: "me", index: catalog.reactions.length - 1 });
  assert.deepEqual(messages, []);
  assert.equal(app.store.database.prepare("SELECT COUNT(*) AS n FROM messages").get().n, 0);
});

test("메뉴 수정은 본인만, 두 사람의 확정 전까지만 가능하다", () => {
  const game = createGame();
  const act = (player, action, items) => game.update(player, {
    kind: "wheel", revision: game.view(player).revision, action, items,
  });
  const first = ["피자", "우동", "초밥"];
  const second = ["돈가스", "쌀국수", "김밥"];
  assert.ok(act(0, "invite"));
  assert.ok(act(1, "accept"));
  assert.ok(act(0, "submitMenus", first));
  assert.equal(act(1, "editMenus"), false);
  assert.ok(act(0, "editMenus"));
  assert.equal(game.view(1).partnerReady, false);
  assert.ok(act(1, "submitMenus", first));
  assert.ok(act(0, "submitMenus", second));
  assert.equal(act(0, "editMenus"), false);
  assert.deepEqual(game.view(1).items, [...second, ...first]);
});
