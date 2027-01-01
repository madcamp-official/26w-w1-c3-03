import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createGame } from "../game.mjs";
import {
  startServer, connectClient, dispatch, flushClients, matchPair, recordEvents,
} from "./helpers.mjs";

const options = { timeout: 10000 };

function start(type) {
  const game = createGame(["a", "b"]);
  assert.equal(game.start("a", { type }), true);
  return game;
}

// a부터 번갈아 둔다.
function play(game, cells) {
  const { id } = game.view("a");
  cells.forEach((value, index) => {
    assert.equal(game.move(index % 2 ? "b" : "a", { id, value }), true, `${index}번째 수`);
  });
}

test("잘못된 게임 요청은 무시한다", () => {
  const game = createGame(["a", "b"]);
  for (const request of [undefined, null, {}, { type: "chess" }, { type: "toString" }]) {
    assert.equal(game.start("a", request), false);
  }
  for (const action of ["move", "next", "close"]) {
    assert.equal(game[action]("a", null), false);
    assert.equal(game[action]("a", { id: 0, value: 0 }), false);
  }
  assert.equal(game.view("a"), null);

  game.start("a", { type: "tictactoe" });
  const { id } = game.view("a");
  for (const value of [undefined, "0", 1.5, -1, 9, NaN]) {
    assert.equal(game.move("a", { id, value }), false);
  }
  assert.equal(game.move("b", { id, value: 0 }), false, "상대 차례");
  assert.equal(game.move("a", { id, value: 0 }), true);
  assert.equal(game.move("b", { id, value: 0 }), false, "이미 둔 칸");
  assert.equal(game.next("a", { id }), false, "끝나기 전");
  assert.equal(game.start("b", { type: "omok" }), false, "진행 중인 게임");
});

test("밸런스 게임은 둘 다 고른 뒤에만 상대의 선택을 공개한다", () => {
  const game = start("balance");
  const { id } = game.view("a");
  assert.equal(game.move("a", { id, value: 2 }), false);
  game.move("a", { id, value: 1 });
  assert.equal(game.move("a", { id, value: 0 }), false, "다시 고르기");

  const hidden = game.view("b");
  assert.equal(hidden.partnerPicked, true);
  assert.equal(hidden.partnerPick, null);
  assert.equal(hidden.finished, false);

  game.move("b", { id, value: 1 });
  assert.equal(game.view("b").partnerPick, 1);
  assert.equal(game.view("a").partnerPick, 1);
  assert.equal(game.view("a").matches, 1);

  // 둘이 동시에 다음을 눌러도 한 문제만 넘어가고, 늦은 선택은 반영되지 않는다.
  assert.equal(game.next("a", { id }), true);
  assert.equal(game.next("b", { id }), false);
  assert.equal(game.move("b", { id, value: 0 }), false);
  const next = game.view("a");
  assert.equal(next.round, 2);
  assert.equal(next.myPick, null);
  assert.equal(next.matches, 1);
  game.move("a", { id: next.id, value: 0 });
  game.move("b", { id: next.id, value: 1 });
  assert.equal(game.view("a").matches, 1);
});

test("틱택토의 승리와 무승부를 판정하고 다음 판은 선공을 바꾼다", () => {
  const game = start("tictactoe");
  play(game, [0, 3, 1, 4, 2]);
  const won = game.view("a");
  assert.equal(won.winner, "me");
  assert.equal(game.view("b").winner, "partner");
  assert.deepEqual(won.line.toSorted((x, y) => x - y), [0, 1, 2]);
  assert.equal(game.move("b", { id: won.id, value: 8 }), false, "끝난 판");

  game.next("a", { id: won.id });
  assert.equal(game.view("b").myTurn, true);
  assert.equal(game.view("b").first, "me");
  assert.ok(game.view("b").board.every(cell => cell === null));

  const drawn = start("tictactoe");
  play(drawn, [0, 1, 2, 4, 3, 5, 7, 6, 8]);
  assert.equal(drawn.view("a").finished, true);
  assert.equal(drawn.view("a").winner, null);
});

test("오목은 네 방향의 다섯 개를 판정하고 줄이 바뀌는 칸은 잇지 않는다", () => {
  const wins = {
    가로: [0, 1, 2, 3, 4],
    세로: [4, 13, 22, 31, 40],
    "오른쪽 아래": [0, 10, 20, 30, 40],
    "왼쪽 아래": [8, 16, 24, 32, 40],
  };
  for (const [name, [c0, c1, c2, c3, c4]] of Object.entries(wins)) {
    // 가운데 칸을 마지막에 둬도 양쪽을 합쳐 센다.
    const game = start("omok");
    play(game, [c0, 72, c1, 74, c3, 76, c4, 78]);
    assert.equal(game.view("a").finished, false, name);
    play(game, [c2]);
    assert.equal(game.view("a").winner, "me", name);
  }

  const wrapped = start("omok");
  play(wrapped, [5, 72, 6, 74, 7, 76, 8, 78, 9]);
  assert.equal(wrapped.view("a").finished, false);
});

async function setup(t) {
  const app = await startServer(t);
  const clients = await Promise.all([connectClient(t, app.url), connectClient(t, app.url)]);
  return { app, clients };
}

test("게임 상태는 같은 방의 두 사람에게 각자 기준으로 전달된다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t);
  const outsider = await connectClient(t, app.url);
  await dispatch(app, first, "start_game", { type: "balance" }); // 매칭 전에는 무시한다.
  await matchPair(app, first, second);
  const [mine, theirs, outside] = [first, second, outsider]
    .map(client => recordEvents(client, "game_state"));
  const messages = recordEvents(first, "new_message");

  await dispatch(app, first, "start_game", { type: "balance" });
  await dispatch(app, second, "start_game", { type: "omok" }); // 동시에 시작해도 하나만 열린다.
  await flushClients(app, first, second);
  assert.equal(mine.length, 1);
  assert.equal(theirs[0].type, "balance");

  await dispatch(app, first, "game_move", { id: mine[0].id, value: 0 });
  await flushClients(app, first, second, outsider);
  assert.equal(mine[1].myPick, 0);
  assert.equal(theirs[1].partnerPicked, true);
  assert.equal(theirs[1].partnerPick, null);

  await dispatch(app, second, "close_game", { id: mine[0].id });
  await flushClients(app, first, second);
  assert.equal(mine[2], null);
  assert.equal(theirs[2], null);
  assert.equal(outside.length, 0);
  assert.equal(messages.length, 0);
});

test("방이 끝나면 게임도 끝나고 새 방으로 이어지지 않는다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t);
  await matchPair(app, first, second);
  await dispatch(app, first, "start_game", { type: "tictactoe" });
  const { id } = app.state.rooms.values().next().value.game.view(first.id);
  const left = once(second, "partner_left");
  await dispatch(app, first, "leave_room");
  await left;

  const states = recordEvents(second, "game_state");
  await dispatch(app, second, "game_move", { id, value: 0 });
  await matchPair(app, first, second);
  await dispatch(app, second, "game_move", { id, value: 0 });
  await flushClients(app, second);
  assert.equal(states.length, 0);
  assert.equal(app.state.rooms.values().next().value.game.view(first.id), null);
});

test("게임이 열려 있는 동안 대화 시간이 멈추고 닫으면 남은 시간부터 이어진다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t);
  await matchPair(app, first, second);
  const expired = [first, second].map(client => recordEvents(client, "room_expired"));
  const [room] = app.state.rooms.values();
  room.expiresAt = Date.now() + 200; // 2분을 기다리지 않도록 남은 시간을 줄인다.
  await dispatch(app, first, "start_game", { type: "omok" });
  await new Promise(resolve => setTimeout(resolve, 300));

  // 원래 종료 시각이 지나도 방과 게임이 유지된다.
  const { id } = room.game.view(first.id);
  await dispatch(app, first, "game_move", { id, value: 0 });
  await flushClients(app, first, second);
  assert.equal(room.game.view(first.id).board[0], "me");
  assert.equal(app.state.rooms.size, 1);
  assert.deepEqual(expired, [[], []]);

  const ends = [first, second].map(client => once(client, "room_expired"));
  await dispatch(app, second, "close_game", { id });
  assert.ok(room.expiresAt > Date.now());
  const [[a], [b]] = await Promise.all(ends);
  assert.equal(a, room.expiresAt);
  assert.equal(b, room.expiresAt);
  assert.equal(app.state.rooms.size, 0);
});

test("게임 중에 나가면 시간 종료가 아니라 퇴장으로 알린다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t);
  await matchPair(app, first, second);
  const expired = recordEvents(second, "room_expired");
  const [room] = app.state.rooms.values();
  await dispatch(app, first, "start_game", { type: "balance" });
  room.expiresAt = Date.now() - 1;
  const left = once(second, "partner_left");
  await dispatch(app, first, "leave_room");
  await left;
  assert.equal(expired.length, 0);
});
