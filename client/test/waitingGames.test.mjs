import assert from "node:assert/strict";
import test from "node:test";
import { clampCat, drawDigits, field, fishPace, judgeDigits, startFish, stepFish } from "../src/screens/waitingGames.ts";
import rules from "../../server/games/rules.json" with { type: "json" };

const falling = (kind, x = 50) => ({ ...startFish(), nextAt: Infinity, items: [{ id: 1, kind, x, y: 0 }] });
function run(game, target, seconds = 5, frame = 1 / 60) {
  for (let t = 0; t < seconds; t += frame) game = stepFish(game, frame, target);
  return game;
}

test("생선은 1점, 금색 생선은 5점이고 놓쳐도 기회는 줄지 않는다", () => {
  assert.equal(run(falling("fish"), 50).score, 1);
  assert.equal(run(falling("gold"), 50).score, 5);
  const missed = run(falling("fish", 10), 85);
  assert.deepEqual([missed.score, missed.lives, missed.items.length], [0, 3, 0]);
});

test("느린 휴대폰에서 프레임이 드물어도 입을 지나친 생선을 받는다", () => {
  assert.equal(run(falling("fish"), 50, 5, .05).score, 1);
});

test("처음 속도에서 시작해 5초마다 상한까지 빨라진다", () => {
  const speeds = Array.from({ length: 12 }, (_, level) => fishPace(level * 5).speed);
  assert.equal(speeds[0], 55);
  assert.equal(speeds.at(-1), 480);
  speeds.forEach((speed, level) => {
    assert.equal(fishPace(level * 5 + 4.99).speed, speed);
    if (level) assert.ok(speed > speeds[level - 1] || speed === 480);
  });
});

test("가장 빠를 때 프레임이 드물어도 입을 지나친 생선을 받는다", () => {
  assert.equal(run({ ...falling("fish"), time: 60 }, 50, 1, .05).score, 1);
});

test("오이에 세 번 맞으면 끝나고 더 진행되지 않는다", () => {
  let game = run(falling("cucumber"), 50);
  assert.deepEqual([game.score, game.lives], [0, 2]);
  game = run({ ...falling("cucumber"), lives: 1 }, 50);
  assert.equal(game.lives, 0);
  assert.equal(stepFish(game, 1, 0), game);
});

test("고양이와 떨어지는 것은 게임 칸을 벗어나지 않는다", () => {
  assert.equal(run(startFish(), -999, 1).cat, clampCat(0));
  assert.equal(run(startFish(), 999, 1).cat, clampCat(field.width));
  for (const roll of [0, .5, .999]) {
    const [item] = stepFish({ ...startFish(), nextAt: 0 }, .01, 50, () => roll).items;
    assert.ok(item.x >= field.item / 2 && item.x <= field.width - field.item / 2);
  }
});

test("숫자야구 정답은 규칙에 맞고 판정은 스트라이크와 볼이다", () => {
  for (let i = 0; i < 300; i++) assert.match(drawDigits(3), new RegExp(rules.baseball.pattern));
  assert.deepEqual(judgeDigits("123", "123"), [3, 0]);
  assert.deepEqual(judgeDigits("132", "123"), [1, 2]);
  assert.deepEqual(judgeDigits("345", "123"), [0, 1]);
  assert.deepEqual(judgeDigits("789", "123"), [0, 0]);
});
