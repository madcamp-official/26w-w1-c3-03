import * as rules from "../achievementRules.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const source = stripTypeScriptTypes(readFileSync(new URL("../../client/src/achievements.ts", import.meta.url), "utf8"))
  .replace(/^import [^;]+;/gm, "").replaceAll("export ", "");
const titles = JSON.parse(readFileSync(new URL("../titles.json", import.meta.url), "utf8"));
const zero = { clicks: 0, wins: 0, spins: 0 };

function client(load) {
  const slots = [];
  let index, effects, dismiss, save;
  function useState(initial) {
    const i = index++;
    if (!(i in slots)) slots[i] = typeof initial === "function" ? initial() : initial;
    return [slots[i], next => slots[i] = typeof next === "function" ? next(slots[i]) : next];
  }
  function useEffect(effect, deps) {
    const i = index++;
    if (deps.every((value, j) => value === slots[i]?.[j])) return;
    slots[i] = deps;
    effects.push(effect);
  }
  const ctx = {
    crypto, performance, titles, useState, useEffect, useRef: current => useState({ current })[0],
    useCallback: f => f, ...rules, createContext() {}, clearTimeout,
    window: {
      addEventListener() {},
      setTimeout(fn, ms) {
        if (ms === 2500) dismiss = fn;
        else save = fn;
      },
    },
    document: { addEventListener() {} },
    requestJson: async (_, __, options) => ({ data: await load(JSON.parse(options.body).progress) }),
  };
  runInNewContext(source, ctx);
  function render(encounters = [], meetings = 0) {
    index = 0;
    effects = [];
    const result = ctx.useAchievements(encounters.reduce((sum, n) => sum + n, 0), false, encounters, meetings);
    for (const effect of effects) effect();
    return result;
  }
  render.dismiss = () => dismiss();
  render.save = () => save();
  return render;
}

test("로그인 직후 새벽 접속을 판정해도 이미 획득한 히든 업적은 다시 뜨지 않는다", async () => {
  const render = client(() => ({ ...zero, secrets: ["night"] }));
  const app = render();
  const sync = app.sync("alice");
  app.track("night");
  assert.equal(render().badge, "");
  await sync;
  assert.equal(render().badge, "");
  assert.deepEqual(Array.from(render().counts.secrets), ["night"]);
});

test("첫 조회 실패 후 재시도에서도 기존 히든 업적을 빼고 새 활동만 저장한다", async () => {
  const uploads = [];
  const render = client(progress => {
    uploads.push(progress);
    if (uploads.length === 1) throw new Error("offline");
    return { ...zero, clicks: 20 + progress.clicks, secrets: ["night"] };
  });
  const app = render();
  const sync = app.sync("alice");
  app.track("night");
  await sync;
  assert.equal(render().error, true);
  render().track("clicks");
  await render.save();
  render();
  assert.equal(render().error, false);
  assert.equal(render().counts.clicks, 21);
  assert.equal(render().badge, "");
  assert.equal(uploads[0].source, uploads[1].source);
  assert.notEqual(uploads[1].source, uploads[2].source);
  assert.deepEqual(uploads[2].secrets, []);
});

test("새 히든 업적은 한 번만 알리고 같은 조건을 다시 만족해도 중복되지 않는다", async () => {
  const uploads = [];
  const render = client(progress => {
    uploads.push(progress);
    return progress;
  });
  const app = render();
  const sync = app.sync("alice");
  app.track("night");
  await sync;
  render();
  assert.equal(render().badge, "히든 업적 · " + titles.night);
  render.dismiss();
  render().track("night");
  assert.equal(render().badge, "");
  assert.deepEqual(Array.from(render().counts.secrets), ["night"]);
  assert.deepEqual(uploads.map(p => p.secrets ?? []), [[], ["night"]]);
});

test("업적과 도감 중 어느 쪽이 먼저 복원돼도 기존 기본·도전 업적은 다시 뜨지 않는다", async () => {
  for (const albumFirst of [true, false]) {
    const render = client(() => ({ ...zero, wins: 20 }));
    const sync = render().sync("alice");
    if (albumFirst) {
      render([3, 1, 1]);
      assert.equal(render([3, 1, 1]).badge, "");
    }
    await sync;
    render([3, 1, 1]);
    assert.equal(render([3, 1, 1]).badge, "");
  }
});

test("도감 복원 뒤 새 만남으로 처음 달성한 도전만 알린다", async () => {
  const render = client(() => zero);
  await render().sync("alice");
  render([1, 1]);
  render([1, 1, 1], 1);
  assert.equal(render([1, 1, 1], 1).badge, "도전 달성 · " + titles.neighbors);
  render.dismiss();
  render([], 1);
  render([1, 1, 1], 1);
  assert.equal(render([1, 1, 1], 1).badge, "");
});

test("로그인 중 게임을 해도 이전 단계는 건너뛰고 새로 도달한 단계만 알린다", async () => {
  for (const wins of [4, 5]) {
    const render = client(progress => ({ ...zero, wins: wins + progress.wins }));
    const app = render();
    const sync = app.sync("alice");
    app.track("wins");
    await sync;
    render();
    assert.equal(render().badge, wins === 4 ? "게임 승리 2단계 달성!" : "");
    assert.equal(render().counts.wins, wins + 1);
  }
});
