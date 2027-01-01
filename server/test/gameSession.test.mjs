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
  tick(9999);
  assert.equal(events.length, 4);
  assert.equal(clock.expiresAt, Infinity);
  assert.equal(events.at(-1)[2], 119000);
});

test("양쪽이 초대와 취소를 반복해도 방 전체에서 10초만 멈춘다", t => {
  const { act, tick, game, clock, events } = setup(t);
  const deadline = clock.expiresAt + 10000;
  for (let i = 0; i < 14; i++) {
    assert.ok(act(i % 2, "invite"));
    assert.equal(game.view(0).pauseLeftMs, Math.max(0, 10000 - i * 9000));
    tick(9000);
    assert.ok(act(0, "cancel"));
  }
  assert.equal(clock.expiresAt, deadline);
  assert.equal(events.at(-1)[2], 4000);
  tick(4000);
  assert.equal(events.at(-1), "expired");
});

function openWheel(t) {
  const session = setup(t);
  const { game, act } = session;
  assert.ok(game.update(0, { action: "invite", kind: "wheel", revision: 0 }));
  assert.ok(act(1, "accept"));
  const submit = player => game.update(player, {
    action: "submitMenus", items: ["초밥", "국수", "김밥"], revision: game.view(player).revision,
  });
  return { ...session, submit };
}

for (const count of [0, 1, 2]) {
  test(`공동 룰렛 ${count}명 확정 후 60초가 지나면 양쪽의 대화가 재개된다`, t => {
    const { game, submit, tick, events, clock } = openWheel(t);
    for (let i = 0; i < count; i++) {
      tick(59000);
      assert.ok(submit(i));
      assert.equal(game.view(1 - i).turnRemainingMs, 60000);
    }
    tick(59999);
    assert.equal(clock.expiresAt, Infinity);
    if (count) assert.equal(submit(0), false);
    tick(1);
    for (const state of events.at(-1).slice(0, 2)) {
      assert.equal(state.phase, "idle");
      assert.equal(state.reason, "wheelTimeout");
    }
    assert.equal(clock.expiresAt, Date.now() + 120000);
  });
}

test("마감 직전 돌린 룰렛은 자동 종료 없이 결과를 보여준다", t => {
  const { act, tick, submit, game, clock } = openWheel(t);
  submit(0);
  submit(1);
  tick(59999);
  assert.ok(act(1, "spin"));
  tick(3400);
  assert.equal(game.view(0).phase, "over");
  assert.equal(game.view(0).index, game.view(1).index);
  assert.equal(clock.expiresAt, Date.now() + 120000);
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

test("텔레파시 첫 선택은 10초 마감을 연장하지 않고 시간 초과 후에는 답을 바꿀 수 없다", t => {
  const { act, tick, game, reveal, clock } = setup(t);
  act(0, "invite");
  act(1, "accept");
  assert.equal(game.view(1).turnRemainingMs, 10000);
  tick(7000);
  assert.ok(act(0, "pick", 1));
  assert.equal(game.view(1).turnRemainingMs, 3000);
  tick(2999);
  assert.equal(game.view(1).timedOut, false);
  tick(1);
  assert.equal(game.view(1).timedOut, true);
  assert.equal(game.view(1).partnerPick, null);
  assert.equal(act(1, "pick", 1), false);
  assert.equal(game.view(0).advanceInMs, 3000);
  tick(3000);
  assert.equal(game.view(0).turnRemainingMs, 10000);
  assert.equal(game.view(0).round, 2);
  tick(9999);
  reveal();
  tick(3000);
  for (let i = 3; i <= 5; i++) {
    tick(10000);
    assert.equal(game.view(1).timedOut, true);
    tick(3000);
  }
  const result = game.view(1);
  assert.equal(result.phase, "over");
  assert.equal(result.review.length, 5);
  assert.equal(result.review[0].partnerPick, null);
  assert.equal(result.answered, 1);
  assert.equal(result.matches, 0);
  assert.equal(clock.expiresAt, Date.now() + 120000);
});

test("룰렛을 다시 고르는 동안에는 기존 마감 시각을 유지한다", t => {
  const { game, submit, tick, act } = openWheel(t);
  assert.ok(submit(0));
  tick(10000);
  assert.ok(act(0, "editMenus"));
  assert.ok(submit(0));
  assert.equal(game.view(1).turnRemainingMs, 50000);
  tick(50000);
  assert.equal(game.view(0).reason, "wheelTimeout");
});
