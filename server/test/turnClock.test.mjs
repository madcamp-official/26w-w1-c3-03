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
    if (kind === "gomoku") {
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
  t.mock.timers.setTime(Date.now() + 5000);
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
  assert.equal(game.view(1).turnRemainingMs, 4000);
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
