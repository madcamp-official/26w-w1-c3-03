import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatClock } from "../chatClock.mjs";
import { createGameSession } from "../gameSession.mjs";
import { land } from "../games/darts.mjs";
import rules from "../games/rules.json" with { type: "json" };

const TURN = 15000;
const { aim, centerSpeed, speedRange, minSpeed, edge } = rules.darts;
// 원하는 자리(x, y)에 꽂히는 손놀림을 거꾸로 계산한다.
function swipe(x, y) {
  const speed = centerSpeed + y * speedRange;
  const angle = Math.atan(x / aim);
  return { vx: speed * Math.sin(angle), vy: speed * Math.cos(angle) };
}
const bull = swipe(0, 0), miss = swipe(3, 0);

// 1번이 초대하므로 먼저 던진다.
function play(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const events = [];
  const clock = createChatClock(Date.now(), () => events.push("expired"));
  const game = createGameSession(clock, (view, ms) => events.push([view(0), view(1), ms]), ["darts"]);
  const act = (player, action, extra, revision = game.view(player).revision) =>
    game.update(player, { action, kind: "darts", revision, ...extra });
  const shoot = (player, at, revision) => act(player, "throw", at, revision);
  assert.ok(act(1, "invite"));
  assert.ok(act(0, "accept"));
  return { events, clock, game, act, shoot, tick: ms => t.mock.timers.tick(ms) };
}

test("가운데에서 멀어질수록 점수가 낮고 판을 벗어나면 0점이다", () => {
  for (const [distance, score] of [[0, 50], [.09, 50], [.11, 30], [.29, 30], [.31, 20], [.49, 20], [.51, 10], [.74, 10], [.76, 5], [.99, 5], [1.01, 0]]) {
    for (const [x, y] of [[distance, 0], [-distance, 0], [0, distance], [0, -distance]]) {
      const { vx, vy } = swipe(x, y);
      const landed = land(vx, vy);
      assert.equal(landed.score, score, `${x}, ${y}`);
      assert.ok(Math.abs(landed.x - x) < 1e-9 && Math.abs(landed.y - y) < 1e-9);
    }
  }
});

test("방향은 좌우를, 세기는 높낮이를 정한다", () => {
  assert.ok(land(1, 3).x > 0 && land(-1, 3).x < 0);
  assert.ok(land(0, centerSpeed + .5).y > 0 && land(0, centerSpeed - .5).y < 0);
});

test("크게 빗나간 다트도 판 바로 바깥에 보인다", () => {
  const low = swipe(0, -1.3);
  for (const [vx, vy] of [[0, 1e300], [1e308, 1e308], [5, Number.MIN_VALUE], [-5, 1e-320], [low.vx, low.vy], [-9, 1]]) {
    const { x, y, score } = land(vx, vy);
    assert.equal(score, 0);
    assert.ok(Math.hypot(x, y) <= edge + 1e-9, `${vx}, ${vy} → ${x}, ${y}`);
  }
});

test("차례가 아니거나 위로 던지지 않은 값은 받지 않는다", t => {
  const { game, shoot, act } = play(t);
  assert.equal(shoot(0, bull), false);
  const wrong = [undefined, NaN, Infinity, "3", null, [3], {}, 0, -3];
  for (const vy of wrong) assert.equal(shoot(1, { vx: 0, vy }), false);
  for (const vx of wrong.slice(0, 7)) assert.equal(shoot(1, { vx, vy: 3 }), false);
  assert.equal(shoot(1, { vx: 0, vy: minSpeed * .9 }), false);
  assert.equal(act(1, "guess", { text: "3" }), false);
  assert.equal(act(1, "move", { at: 0 }), false);
  assert.deepEqual(game.view(0).throws, []);
  const { revision } = game.view(1);
  assert.ok(shoot(1, bull));
  assert.equal(shoot(1, bull, revision), false); // 두 번 보내도 한 발만 반영된다.
  assert.equal(shoot(1, bull), false);
  assert.equal(game.view(0).throws.length, 1);
});

test("번갈아 세 발씩 던지고 합계가 높은 사람이 이긴다", t => {
  const { game, shoot, act, events } = play(t);
  const { match } = game.view(0);
  for (let i = 0; i < 6; i++) {
    const view = game.view(0);
    assert.deepEqual([view.phase, view.turn, view.match, view.throws.length], ["play", i % 2 + 1, match, i]);
    assert.ok(shoot(i % 2 ? 0 : 1, i % 2 ? bull : miss));
  }
  const [mine, partner] = [game.view(0), game.view(1)];
  assert.deepEqual([mine.phase, mine.winner, mine.mine, partner.mine, mine.reason], ["over", 2, 2, 1, undefined]);
  assert.deepEqual(mine.throws, partner.throws); // 두 화면의 착지점이 같다.
  assert.deepEqual(mine.throws.map(one => [one.player, one.score]), [[1, 0], [2, 50], [1, 0], [2, 50], [1, 0], [2, 50]]);
  assert.equal(mine.turnRemainingMs, undefined);
  assert.equal(shoot(1, bull), false);
  const count = events.length;
  t.mock.timers.tick(TURN);
  assert.equal(events.filter(event => event !== "expired").length, count); // 끝난 뒤에는 시간패가 없다.
  assert.ok(act(0, "invite"));
});

test("합계가 같으면 비긴다", t => {
  const { game, shoot } = play(t);
  for (let i = 0; i < 6; i++) assert.ok(shoot(i % 2 ? 0 : 1, bull));
  assert.deepEqual([game.view(0).phase, game.view(0).winner], ["over", 0]);
});

test("한 발마다 15초이고 시간 안에 던지지 못한 사람이 진다", t => {
  const { game, shoot, tick } = play(t);
  tick(TURN - 1);
  assert.ok(shoot(1, bull));
  assert.equal(game.view(0).turnRemainingMs, TURN);
  tick(TURN - 1);
  assert.equal(game.view(0).phase, "play");
  tick(1);
  const view = game.view(0);
  assert.deepEqual([view.phase, view.winner, view.reason, view.throws.length], ["over", 1, "timeout", 1]);
});

test("기권하면 상대가 이기고 예약한 시간이 사라진다", t => {
  const { game, shoot, act, tick, events } = play(t);
  assert.ok(shoot(1, bull));
  assert.ok(act(1, "resign")); // 상대 차례에도 기권할 수 있다.
  assert.deepEqual([game.view(0).winner, game.view(0).reason], [2, "resign"]);
  const count = events.length;
  tick(TURN * 2);
  assert.equal(events.length, count);
});

test("던지는 동안 채팅 시간이 멈춘다", t => {
  const { game, shoot, clock, tick, events } = play(t);
  const before = events.at(-1)[2];
  for (let i = 0; i < 5; i++) { tick(TURN - 1); assert.ok(shoot(i % 2 ? 0 : 1, bull)); }
  assert.equal(events.at(-1)[2], before);
  assert.ok(Date.now() < clock.expiresAt);
  game.stop();
});

test("두 화면이 모두 지원할 때만 초대할 수 있다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const game = createGameSession(createChatClock(Date.now(), () => {}), () => {}, ["baseball", "word", "profile"]);
  assert.equal(game.update(0, { action: "invite", kind: "darts", revision: 0 }), false);
});
