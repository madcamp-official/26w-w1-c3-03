import { test } from "node:test";
import assert from "node:assert/strict";
import { createGameSession } from "../gameSession.mjs";
import { createChatClock } from "../chatClock.mjs";

function match(t, kind) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const events = [];
  const clock = createChatClock(Date.now(), () => events.push("expired"));
  const game = createGameSession(clock, (view, ms) => events.push([view(0), view(1), ms]));
  const act = (player, action, at) => game.update(player, { action, kind, at, revision: game.view(player).revision });
  const tick = ms => t.mock.timers.tick(ms);
  act(1, "invite");
  tick(1500);
  assert.equal(game.view(0).turnRemainingMs, undefined);
  act(0, "accept");
  return { game, clock, act, tick, events };
}

for (const [kind, limit, at] of [["tic", 5000, 0], ["gomoku", 5000, 112]]) {
  test(kind + "의 합법적인 착수만 시간을 초기화하고 시간패를 양쪽에 한 번 전달한다", t => {
    const { game, clock, act, tick, events } = match(t, kind);
    {
      assert.equal(game.view(0).turnRemainingMs, 8000);
      tick(2999);
      assert.equal(act(1, "move", at), false);
      tick(1);
    }
    assert.equal(game.view(1).turnRemainingMs, limit);
    tick(limit - 1);
    assert.equal(act(0, "move", at), false);
    assert.equal(act(1, "timeout"), false);
    assert.equal(game.view(0).turnRemainingMs, 1);
    assert.ok(act(1, "move", at));
    assert.equal(game.view(0).turnRemainingMs, limit);
    tick(limit - 1);
    assert.equal(act(0, "move", at), false);
    assert.equal(game.view(0).turnRemainingMs, 1);
    assert.equal(clock.expiresAt, Infinity);
    tick(1);
    const [a, b, ms] = events.at(-1);
    for (const state of [a, b]) {
      assert.equal(state.phase, "over");
      assert.equal(state.reason, "timeout");
      assert.equal(state.winner, 1);
      assert.equal(state.revision, 4);
      assert.equal(state.turnRemainingMs, undefined);
    }
    assert.equal(clock.expiresAt, Date.now() + ms);
    assert.equal(act(0, "move", at + 1), false);
    tick(1000);
    assert.equal(events.length, 4);
  });
}

test("타이머 콜백이 밀려도 마감 시각부터 착수를 거부하고 후공이 승리한다", t => {
  const { act, events, game } = match(t, "tic");
  t.mock.timers.setTime(Date.now() + 8000);
  assert.equal(act(1, "move", 0), false);
  assert.equal(game.view(0).winner, 2);
  assert.equal(game.view(0).board[0], 0);
  assert.equal(events.at(-1)[1].reason, "timeout");
});

test("기권·재대결·퇴장 시 이전 차례의 만료 예약을 취소한다", t => {
  const { act, tick, events, game, clock } = match(t, "tic");
  tick(4000);
  act(0, "resign");
  act(0, "invite");
  act(1, "accept");
  tick(1000);
  assert.equal(game.view(1).turnRemainingMs, 7000);
  game.stop();
  clock.stop();
  const count = events.length;
  tick(120000);
  assert.equal(events.length, count);
});

test("오목 재대결에서도 3초 준비가 끝나자마자 중앙에 착수할 수 있다", t => {
  const { game, act, tick } = match(t, "gomoku");
  assert.ok(act(1, "resign"));
  assert.ok(act(0, "invite"));
  assert.ok(act(1, "accept"));
  assert.equal(act(0, "move", 112), false);
  tick(3000);
  assert.ok(act(0, "move", 112));
  assert.equal(game.view(1).turnRemainingMs, 5000);
});

for (const kind of ["baseball", "word"]) {
  test(kind + "도 수락하고 3초를 센 뒤에 추측을 받고 제한 시간 3분을 온전히 준다", t => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
    const clock = createChatClock(Date.now(), () => {});
    const game = createGameSession(clock, () => {}, [kind]);
    const text = kind === "word" ? "ㅋㅑㅋㅛㅋ" : "123";
    const act = (player, action) => game.update(player, { action, kind, text, revision: game.view(player).revision });
    act(0, "invite");
    act(1, "accept");
    assert.equal(game.view(0).turnRemainingMs, 183000);
    t.mock.timers.tick(2999);
    for (const player of [0, 1]) assert.equal(act(player, "guess"), false);
    assert.deepEqual(game.view(0).guesses, []);
    t.mock.timers.tick(1);
    assert.equal(game.view(0).turnRemainingMs, 180000);
    assert.ok(act(1, "guess"));
    assert.equal(game.view(1).guesses.length, 1);
    // 세는 동안에도 기권할 수 있다.
    if (game.view(0).phase === "play") act(0, "resign");
    act(0, "invite");
    act(1, "accept");
    assert.ok(act(0, "resign"));
  });
}

for (const turnSeconds of [10, 15]) {
  test(`오목은 초대한 사람이 고른 ${turnSeconds}초를 모든 차례에 쓴다`, t => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
    const game = createGameSession(createChatClock(Date.now(), () => {}), () => {});
    const act = (player, action, more) => game.update(player, { action, ...more, revision: game.view(player).revision });
    assert.ok(act(0, "invite", { kind: "gomoku", turnSeconds }));
    assert.equal(game.view(1).turnSeconds, turnSeconds); // 받은 사람이 수락하기 전에 본다.
    assert.ok(act(1, "accept"));
    assert.equal(game.view(0).turnRemainingMs, turnSeconds * 1000 + 3000);
    t.mock.timers.tick(3000);
    for (const [i, at] of [112, 0, 1].entries()) {
      t.mock.timers.tick(turnSeconds * 1000 - 1);
      assert.ok(act(i % 2, "move", { at }));
      assert.equal(game.view(0).turnRemainingMs, turnSeconds * 1000);
    }
    t.mock.timers.tick(turnSeconds * 1000);
    assert.equal(game.view(0).reason, "timeout");
    assert.equal(game.view(0).turnSeconds, turnSeconds); // 한 판 더에서 같은 시간을 쓴다.
  });
}

test("오목의 시간은 정해진 세 가지만 받고, 보내지 않으면 5초이며, 다른 게임에서는 무시한다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const game = createGameSession(createChatClock(Date.now(), () => {}), () => {});
  const act = (player, action, more) => game.update(player, { action, ...more, revision: game.view(player).revision });
  for (const turnSeconds of [0, 6, 3600, -5, "10", null, [10], NaN]) {
    assert.equal(act(0, "invite", { kind: "gomoku", turnSeconds }), false);
  }
  assert.equal(game.view(0).phase, "idle");
  assert.ok(act(0, "invite", { kind: "gomoku" }));
  assert.equal(game.view(0).turnSeconds, 5);
  act(0, "cancel");
  assert.ok(act(0, "invite", { kind: "tic", turnSeconds: 15 }));
  act(1, "accept");
  assert.equal(game.view(0).turnSeconds, undefined);
  assert.equal(game.view(0).turnRemainingMs, 8000);
});
