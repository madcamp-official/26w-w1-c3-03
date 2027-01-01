import { test } from "node:test";
import assert from "node:assert/strict";
import { createGameSession } from "../gameSession.mjs";
import { createChatClock } from "../chatClock.mjs";

function setup(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const events = [];
  const clock = createChatClock(Date.now(), () => events.push("expired"));
  const game = createGameSession(clock, (view, remaining) => events.push([view(0), view(1), remaining]));
  const act = (player, action, at) => game.update(player, {
    action, kind: "balance", at, revision: game.view(player).revision,
  });
  const reveal = () => {
    assert.ok(act(0, "pick", 1));
    assert.equal(game.view(1).partnerPick, null);
    assert.ok(act(1, "pick", 0));
  };
  return { clock, game, events, act, reveal, tick: ms => t.mock.timers.tick(ms) };
}

test("초대 유예 10초 뒤 시계만 재개하고 늦게 수락한 경우도 남은 시간을 보존한다", t => {
  const { act, tick, events, clock, game } = setup(t);
  act(0, "invite");
  assert.equal(game.view(0).pauseLeftMs, 10000);
  tick(9999);
  assert.equal(game.view(1).pauseLeftMs, 1);
  assert.equal(clock.expiresAt, Infinity);
  tick(1);
  assert.equal(events.at(-1)[1].invitePaused, false);
  assert.equal(events.at(-1)[0].pauseLeftMs, 0);
  assert.equal(clock.expiresAt, Date.now() + 120000);
  tick(3500);
  act(1, "accept");
  assert.equal(events.at(-1)[2], 116500);
  tick(30000);
  act(1, "resign");
  tick(116500);
  assert.equal(events.at(-1), "expired");
});

test("취소 및 수락 시 남은 초대 예약을 제거한다", t => {
  const { act, tick, clock, events } = setup(t);
  act(0, "invite");
  tick(2000);
  act(1, "cancel");
  assert.equal(clock.expiresAt, Date.now() + 120000);
  tick(1000);
  act(1, "invite");
  act(0, "accept");
  tick(10000);
  assert.equal(events.length, 4);
  assert.equal(clock.expiresAt, Infinity);
  assert.equal(events.at(-1)[2], 119000);
});

test("텔레파시는 양쪽 답 공개 3초 후에만 다음 문제나 최종 결과로 넘어간다", t => {
  const { act, tick, reveal, game, clock } = setup(t);
  act(0, "invite");
  act(1, "accept");
  for (let round = 1; round <= 5; round++) {
    assert.equal(game.view(0).round, round);
    assert.equal(game.view(0).advanceInMs, undefined);
    reveal();
    for (const player of [0, 1]) {
      const state = game.view(player);
      assert.equal(state.advanceInMs, 3000);
      assert.equal(state.ready, undefined);
      assert.equal(state.partnerReady, undefined);
      assert.equal(act(player, "next"), false);
    }
    tick(2999);
    assert.equal(game.view(0).round, round);
    assert.equal(game.view(1).advanceInMs, 1);
    tick(1);
  }
  assert.equal(game.view(0).phase, "over");
  assert.equal(game.view(1).review.length, 5);
  assert.ok(Number.isFinite(clock.expiresAt));
});

test("결과 표시 중 퇴장하면 방에 남은 예약도 취소한다", t => {
  const { act, tick, game, clock, events, reveal } = setup(t);
  act(0, "invite");
  act(1, "accept");
  reveal();
  game.stop();
  clock.stop();
  const count = events.length;
  tick(200000);
  assert.equal(events.length, count);
});
