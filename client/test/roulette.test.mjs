import test from "node:test";
import assert from "node:assert/strict";
import { drawPool, menuChoices, outings, outingCategories, recordDraw, remainingChoices } from "../src/screens/lunchData.ts";

test("대전 놀거리는 이름이 고유하고 공동 룰렛과 지도 검색에서 사용할 수 있다", () => {
  const meals = new Set(menuChoices("전체").map(item => item.name));
  assert.equal(new Set(outings.map(item => item.name)).size, outings.length);
  for (const item of outings) {
    assert.ok(!meals.has(item.name) && item.name.length <= 12 && item.name.trim());
    assert.ok(item.outing.search.startsWith("대전 "));
    assert.ok(outingCategories.includes(item.outing.theme));
  }
});

test("놀거리 분류별로 중복 없이 추첨하고 음식 기록을 유지한다", () => {
  const food = menuChoices("전체")[0];
  let history = recordDraw({}, "전체", food);
  for (const category of outingCategories) {
    const pool = drawPool(category);
    assert.ok(pool.length >= 2);
    for (const [i, item] of pool.entries()) {
      assert.deepEqual(remainingChoices(category, history), pool.slice(i));
      history = recordDraw(history, category, item);
    }
    assert.deepEqual(remainingChoices(category, history), pool.slice(0, -1));
    history = recordDraw(history, category, pool[0]);
    assert.deepEqual(remainingChoices(category, history), pool.slice(1));
  }
  assert.deepEqual(history["전체"], [food]);
});
