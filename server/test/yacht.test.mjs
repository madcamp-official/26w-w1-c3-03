import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatClock } from "../chatClock.mjs";
import { createGame } from "../game.mjs";
import { createGameSession } from "../gameSession.mjs";
import { createYacht } from "../games/yacht.mjs";
import { categories, emptyScores, roll, totals } from "../games/yachtRules.mjs";

const TURN = 30000;
const names = categories.map(({ name }) => name);
const points = (name, dice) => categories[names.indexOf(name)].points(dice);
const all = value => Array(5).fill(value);

test("족보마다 규칙대로 점수를 매긴다", () => {
  assert.equal(names.length, 12);
  assert.deepEqual(categories.slice(0, 6).map(one => one.points([1, 1, 3, 6, 6])), [2, 0, 3, 0, 0, 12]);
  assert.equal(points("초이스", [1, 2, 3, 5, 6]), 17);
  for (const [name, dice, score] of [
    ["포 다이스", [4, 4, 4, 4, 2], 18], ["포 다이스", all(3), 15], ["포 다이스", [4, 4, 4, 2, 2], 0],
    ["풀하우스", [5, 5, 2, 2, 2], 16], ["풀하우스", all(6), 30], ["풀하우스", [5, 5, 5, 5, 2], 0], ["풀하우스", [5, 5, 2, 2, 1], 0],
    ["S. 스트레이트", [1, 2, 3, 4, 6], 15], ["S. 스트레이트", [3, 4, 4, 5, 6], 15], ["S. 스트레이트", [5, 4, 3, 2, 1], 15],
    ["S. 스트레이트", [1, 2, 3, 5, 6], 0],
    ["L. 스트레이트", [1, 2, 3, 4, 5], 30], ["L. 스트레이트", [6, 5, 4, 3, 2], 30], ["L. 스트레이트", [1, 2, 3, 4, 6], 0],
    ["요트", all(1), 50], ["요트", [1, 1, 1, 1, 2], 0],
  ]) assert.equal(points(name, dice), score, `${name} ${dice}`);
});

test("에이스부터 식스까지 63점이면 35점을 더하고 최고점은 325점이다", () => {
  assert.deepEqual(totals([3, 6, 9, 12, 15, 17, ...Array(6).fill(null)]), { upper: 62, bonus: 0, total: 62 });
  assert.deepEqual(totals([3, 6, 9, 12, 15, 18, ...Array(6).fill(0)]), { upper: 63, bonus: 35, total: 98 });
  const best = [...[1, 2, 3, 4, 5, 6].map(all), all(6), all(6), all(6), [1, 2, 3, 4, 5], [1, 2, 3, 4, 5], all(6)];
  assert.equal(totals(best.map((dice, i) => categories[i].points(dice))).total, 325);
  assert.equal(totals(emptyScores()).total, 0);
});

test("남긴 주사위만 그대로 두고 세 번까지 굴린다", () => {
  const six = () => 6;
  assert.deepEqual(roll([], 0, undefined, six), all(6));
  assert.deepEqual(roll([1, 2, 3, 4, 5], 1, [true, false, true, false, false], six), [1, 6, 3, 6, 6]);
  assert.equal(roll([1, 2, 3, 4, 5], 3, Array(5).fill(false), six), null);
  for (const keep of [undefined, null, [], [true], Array(6).fill(false), [0, 0, 0, 0, 0], "ttttt", Array(5).fill(true)])
    assert.equal(roll([1, 2, 3, 4, 5], 1, keep, six), null);
});

// 정한 순서대로 나오는 주사위로 진행한다. 1번이 초대하므로 먼저 굴린다.
function fixed(values) {
  const game = createYacht(() => values.shift() ?? 1);
  let state = { host: 1, phase: "play", ...game.start(3) };
  return { game, get state() { return state; }, act(player, request) {
    const result = game.act(state, player, request);
    if (result) { assert.equal(result.bump, true); state = result.state; }
    return !!result;
  } };
}

test("굴린 뒤 빈 족보에 기록하면 차례가 넘어간다", () => {
  const one = fixed([2, 2, 2, 3, 3, 6, 6]);
  const keep = [true, true, true, false, false];
  assert.equal(one.act(0, { action: "roll" }), false); // 상대 차례
  assert.equal(one.act(1, { action: "score", category: 0 }), false); // 굴리기 전
  assert.ok(one.act(1, { action: "roll" }));
  assert.ok(one.act(1, { action: "roll", keep }));
  assert.deepEqual([one.state.dice, one.state.kept, one.state.rolls], [[2, 2, 2, 6, 6], keep, 2]);
  for (const category of [-1, 12, 1.5, "8", null, undefined, NaN]) assert.equal(one.act(1, { action: "score", category }), false);
  assert.ok(one.act(1, { action: "score", category: 8 }));
  assert.equal(one.state.scores[0][8], 18);
  assert.deepEqual(one.state.last, { player: 1, category: 8, points: 18, dice: [2, 2, 2, 6, 6] });
  assert.deepEqual([one.state.dice, one.state.rolls, one.game.view(one.state).turn], [[], 0, 2]);
  assert.equal(one.act(1, { action: "roll" }), false);
  // 상대는 이미 기록한 족보와 상관없이 자기 칸에 쓴다.
  assert.ok(one.act(0, { action: "roll" }));
  assert.ok(one.act(0, { action: "score", category: 8 }));
  assert.ok(one.act(1, { action: "roll" }));
  assert.equal(one.act(1, { action: "score", category: 8 }), false); // 한 번 쓴 칸
});

function finishWith(values) {
  const one = fixed(values);
  for (let category = 0; category < 12; category++) for (const player of [1, 0]) {
    assert.equal(one.state.phase, "play");
    assert.ok(one.act(player, { action: "roll" }));
    assert.ok(one.act(player, { action: "score", category }));
  }
  return one.state;
}

test("둘 다 12개를 채우면 합계로 승패를 정하고 같으면 비긴다", () => {
  const draw = finishWith([]);
  assert.deepEqual([draw.phase, draw.winner, draw.reason], ["over", 0, undefined]);
  assert.deepEqual(draw.scores[0], draw.scores[1]);
  assert.equal(finishWith([1, 1, 1, 1, 1, 2, 2, 2, 2, 2]).winner, 1); // 상대는 에이스가 0점
  assert.equal(finishWith([2, 2, 2, 2, 2]).winner, 2);
});

function play(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const game = createGameSession(createChatClock(Date.now(), () => {}), () => {}, ["yacht"]);
  const act = (player, action, extra, revision = game.view(player).revision) =>
    game.update(player, { action, kind: "yacht", revision, ...extra });
  assert.ok(act(1, "invite"));
  assert.ok(act(0, "accept"));
  return { game, act, tick: ms => t.mock.timers.tick(ms) };
}

test("같은 버전으로 두 번 보내면 한 번만 굴리고 두 화면이 같은 주사위를 본다", t => {
  const { game, act } = play(t);
  const { revision } = game.view(1);
  assert.ok(act(1, "roll", {}, revision));
  assert.equal(act(1, "roll", { keep: Array(5).fill(false) }, revision), false);
  const [guest, host] = [game.view(0), game.view(1)];
  assert.equal(guest.rolls, 1);
  assert.deepEqual(guest.dice, host.dice);
  assert.ok(guest.dice.length === 5 && guest.dice.every(value => value >= 1 && value <= 6));
  assert.deepEqual([guest.mine, host.mine, host.turn], [2, 1, 1]);
  game.stop();
});

test("굴리거나 기록할 때마다 30초를 새로 주고 시간을 넘기면 진다", t => {
  const { game, act, tick } = play(t);
  tick(TURN - 1);
  assert.ok(act(1, "roll"));
  tick(TURN - 1);
  assert.ok(act(1, "score", { category: 6 }));
  assert.equal(game.view(0).turnRemainingMs, TURN);
  tick(TURN);
  assert.deepEqual([game.view(0).phase, game.view(0).winner, game.view(0).reason], ["over", 1, "timeout"]);
});

test("기권하면 상대가 이긴다", t => {
  const { game, act } = play(t);
  assert.ok(act(1, "resign"));
  assert.deepEqual([game.view(0).winner, game.view(0).reason], [2, "resign"]);
});

test("두 화면이 모두 지원할 때만 초대할 수 있다", () => {
  assert.equal(createGame(["darts"]).update(0, { action: "invite", kind: "yacht", revision: 0 }), false);
});
