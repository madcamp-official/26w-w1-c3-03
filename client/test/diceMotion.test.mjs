import assert from "node:assert/strict";
import { test } from "node:test";
import { FLIGHT, lift, normals, restYaw, resting, rollPose, turn } from "../src/screens/diceMotion.ts";

const near = (a, b) => Math.abs(a - b) < 1e-9;
const roll = { seed: 7, half: 24, from: { x: 180, y: -40 } };

test("어느 눈이든 그 면이 위를 보고 멈춘다", () => {
  for (let value = 1; value <= 6; value++) {
    assert.ok(near(turn(resting(value, .3), normals[value - 1])[2], 1));
    for (let index = 0; index < 5; index++) {
      const end = rollPose({ ...roll, value, index, order: index, time: FLIGHT });
      const rest = resting(value, restYaw(index, value));
      assert.ok(end.matrix.every((cell, i) => near(cell, rest[i])));
      assert.ok(near(end.x, 0) && near(end.y, 0) && near(end.z, roll.half));
    }
  }
});

test("구르는 동안 모양이 찌그러지거나 바닥을 뚫지 않는다", () => {
  for (let time = 0; time <= FLIGHT; time += 10) {
    const pose = rollPose({ ...roll, value: 4, index: 0, order: 0, time });
    const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(axis => turn(pose.matrix, axis));
    for (const axis of axes) assert.ok(near(Math.hypot(...axis), 1));
    assert.ok(pose.z - lift(pose.matrix, roll.half) >= -1e-9);
  }
});

test("순서가 늦은 주사위는 아직 통 안에 있다", () => {
  assert.equal(rollPose({ ...roll, value: 1, index: 4, order: 4, time: 0 }), null);
  assert.ok(rollPose({ ...roll, value: 1, index: 0, order: 0, time: 0 }));
});

test("마주 보는 면의 합은 7이다", () => {
  for (let i = 0; i < 3; i++) assert.deepEqual(normals[i].map(n => n || 0), normals[5 - i].map(n => -n || 0));
});
