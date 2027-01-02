import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { menuChoices, places } from "../src/screens/lunchData.ts";
import { lunchArt } from "../src/preload.ts";

const meals = new Map(menuChoices("전체").map(item => [item.name, item.icon]));

test("떡볶이와 김치찌개, 김밥과 초밥에 각각 맞는 그림을 쓴다", () => {
  assert.equal(meals.get("떡볶이"), "tteokbokki");
  assert.equal(meals.get("김치찌개"), "stew");
  assert.equal(meals.get("김밥"), "gimbap");
  assert.equal(meals.get("초밥"), "sushi");
});

test("기본 메뉴와 술에 서로 다른 SVG가 있고 맛집에서도 같은 음식은 같은 그림을 쓴다", () => {
  const seen = new Map();
  for (const { name, icon } of [...menuChoices("전체"), ...menuChoices("술")]) {
    const file = new URL("../public" + lunchArt(icon), import.meta.url);
    const svg = readFileSync(file, "utf8").trim();
    assert.match(svg, /^<svg\b/);
    assert.ok(!seen.has(svg), name + " 그림 중복: " + seen.get(svg));
    seen.set(svg, name);
  }
  for (const { choices } of places) {
    for (const { meal, icon } of choices) {
      if (meals.has(meal)) assert.equal(icon, meals.get(meal), meal);
    }
  }
});
