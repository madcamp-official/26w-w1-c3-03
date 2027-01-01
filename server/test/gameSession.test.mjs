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

test("양쪽의 준비를 구분하고 결과를 2초 이상 유지한 뒤 8초 자동 전환과 중복 진행을 막는다", t => {
  const { act, tick, events, reveal, game, clock } = setup(t);
  act(0, "invite");
  act(1, "accept");
  assert.equal(act(0, "next"), false);
  reveal();
  const revision = game.view(0).revision;
  act(1, "next");
  assert.equal(events.at(-1)[0].partnerReady, true);
  assert.equal(events.at(-1)[0].ready, false);
  assert.equal(act(1, "next"), false);
  act(0, "next");
  tick(1999);
  assert.equal(game.view(0).round, 1);
  tick(1);
  assert.equal(game.view(0).round, 2);
  reveal();
  assert.equal(game.update(1, { revision, action: "next" }), false);
  act(0, "next");
  tick(7999);
  assert.equal(game.view(0).round, 2);
  tick(1);
  for (const round of [3,4,5]) {
    assert.equal(game.view(0).round, round);
    reveal();
    tick(3000);
    act(0, "next");
    act(1, "next");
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
