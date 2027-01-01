import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatClock } from "../chatClock.mjs";
import { createGameSession } from "../gameSession.mjs";
import { connectClient, dispatch, flushClients, recordEvents, startServer } from "./helpers.mjs";

const SETUP = 120000, TURN = 60000;
const items = ["gender", "class", "mbti", "name"];
// 서로 겹치지 않는 값으로 두어 어디로든 새면 바로 찾을 수 있다.
const mine = [
  { gender: "남", class: "7", mbti: "INFP", name: "김수달" },
  { gender: "여", class: "12", mbti: "ESTJ", name: "박너구리" },
];

// 1번이 초대하므로 먼저 답한다.
function play(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const events = [];
  const clock = createChatClock(Date.now(), () => events.push("expired"));
  const game = createGameSession(clock, (view, ms) => {
    events.push([view(0), view(1), ms]);
    for (const player of [0, 1]) checkSecret(view(player));
  }, ["profile"]);
  const act = (player, action, extra, revision = game.view(player).revision) =>
    game.update(player, { action, kind: "profile", revision, ...extra });
  const tick = ms => t.mock.timers.tick(ms);
  const start = () => { assert.ok(act(1, "invite")); assert.ok(act(0, "accept")); };
  const begin = () => { start(); for (const player of [0, 1]) assert.ok(act(player, "answers", { answers: mine[player] })); };
  const guess = (player, text) => act(player, "guess", { text });
  return { events, clock, game, act, tick, start, begin, guess };
}

// 상대가 직접 맞힌 값과 내가 낸 답을 빼면 누구의 정답도 화면에 가지 않는다.
function checkSecret(view) {
  assert.equal(view.answers, undefined);
  const { results = [], ...rest } = view;
  for (const text of ["INFP", "ESTJ", "김수달", "박너구리"]) assert.ok(!JSON.stringify(rest).includes(text));
  for (const result of results) assert.deepEqual(Object.keys(result), ["player", "item", "text", "correct"]);
}

test("동시에 입력한 정답이 모두 반영되고 둘 다 준비해야 퀴즈를 시작한다", t => {
  const { game, act, start, guess } = play(t);
  start();
  const { revision } = game.view(0);
  assert.equal(guess(1, "남"), false);
  assert.ok(act(0, "answers", { answers: mine[0] }, revision));
  assert.equal(game.view(0).ready, true);
  assert.equal(game.view(0).partnerReady, false);
  assert.equal(game.view(1).partnerReady, true);
  assert.equal(game.view(1).stage, "setup");
  assert.equal(act(0, "answers", { answers: mine[1] }, revision), false); // 준비한 뒤에는 바꿀 수 없다.
  assert.ok(act(1, "answers", { answers: mine[1] }, revision));
  const view = game.view(0);
  assert.deepEqual([view.stage, view.item, view.turn, view.revision], ["quiz", "gender", 1, revision + 1]);
});

test("형식이 잘못된 정답은 받지 않는다", t => {
  const { act, start, game } = play(t);
  start();
  for (const wrong of [undefined, null, "INFP", {}, { ...mine[0], gender: "비밀" }, { ...mine[0], gender: undefined },
    { ...mine[0], class: "0" }, { ...mine[0], class: "100" }, { ...mine[0], class: 3 }, { ...mine[0], class: "3분반" },
    { ...mine[0], mbti: "infp" }, { ...mine[0], mbti: "INF" }, { ...mine[0], mbti: ["INFP"] },
    { ...mine[0], name: "김" }, { ...mine[0], name: " 김수달" }, { ...mine[0], name: "가".repeat(11) }, { ...mine[0], name: "ㄱㄴ" }]) {
    assert.equal(act(0, "answers", { answers: wrong }), false);
  }
  assert.equal(game.view(0).ready, false);
});

test("초대한 사람부터 항목마다 한 번씩 답하고 많이 맞힌 사람이 이긴다", t => {
  const { game, begin, guess, events } = play(t);
  begin();
  const answers = [["남", "남"], ["7", "3"], ["INFP", "ESTJ"], ["김수달", "박너구"]]; // [1번의 답, 0번의 답]
  items.forEach((item, i) => {
    assert.equal(game.view(0).item, item);
    assert.equal(guess(0, answers[i][1]), false); // 차례가 아니다.
    assert.equal(guess(1, "없는 값"), false);
    assert.ok(guess(1, answers[i][0]));
    assert.equal(guess(1, answers[i][0]), false); // 한 항목에 한 번만 답한다.
    assert.equal(game.view(1).results.at(-1).correct, true);
    assert.ok(guess(0, answers[i][1]));
    assert.equal(game.view(1).results.at(-1).correct, item === "mbti");
  });
  const [a, b] = events.at(-1);
  for (const view of [a, b]) {
    assert.deepEqual([view.phase, view.winner, view.results.length, view.turn, view.item], ["over", 1, 8, undefined, undefined]);
    assert.equal(view.turnRemainingMs, undefined);
  }
  assert.deepEqual([a.mine, b.mine], [2, 1]);
  assert.ok(!JSON.stringify([a, b]).includes("박너구리")); // 틀린 정답은 끝나도 알려 주지 않는다.
});

test("맞힌 수가 같으면 비긴다", t => {
  const { game, begin, tick } = play(t);
  begin();
  for (let i = 0; i < 8; i++) tick(TURN);
  assert.deepEqual([game.view(0).phase, game.view(0).winner, game.view(0).reason], ["over", 0, undefined]);
});

test("입력 단계에서 그만두거나 시간이 지나면 승패와 정답을 남기지 않는다", t => {
  const { game, clock, act, start, tick, events } = play(t);
  start();
  assert.ok(act(0, "answers", { answers: mine[0] }));
  assert.ok(act(1, "resign"));
  for (const player of [0, 1]) assert.deepEqual(Object.keys(game.view(player)).sort(), ["phase", "reason", "revision"]);
  assert.notEqual(clock.expiresAt, Infinity); // 채팅 시간이 다시 흐른다.

  start();
  tick(30000);
  assert.ok(act(1, "answers", { answers: mine[1] }));
  assert.equal(game.view(0).turnRemainingMs, SETUP - 30000); // 한 명이 준비해도 시간이 늘지 않는다.
  tick(SETUP - 30000 - 1);
  assert.equal(game.view(0).phase, "play");
  tick(1);
  const { phase, reason, winner } = game.view(0);
  assert.deepEqual([phase, reason, winner], ["idle", "decline", undefined]);
  assert.notEqual(clock.expiresAt, Infinity);
  const count = events.length;
  tick(1000);
  assert.equal(events.length, count);
});

test("1분이 지나면 오답으로 넘어가고 다음 차례에도 1분을 준다", t => {
  const { game, begin, guess, tick, clock } = play(t);
  begin();
  assert.equal(game.view(0).turnRemainingMs, TURN);
  tick(TURN);
  assert.deepEqual(game.view(0).results, [{ player: 1, item: "gender", text: null, correct: false }]);
  assert.deepEqual([game.view(0).turn, game.view(0).turnRemainingMs], [2, TURN]);
  tick(TURN);
  assert.deepEqual([game.view(0).item, game.view(0).turn, game.view(0).results.length], ["class", 1, 2]);
  tick(TURN - 1);
  assert.ok(guess(1, "7"));
  assert.equal(game.view(0).turnRemainingMs, TURN);
  tick(TURN - 1);
  assert.equal(game.view(0).results.length, 3);
  assert.equal(clock.expiresAt, Infinity); // 게임 중에는 채팅 시간이 멈춘다.
});

test("퀴즈 중에 그만두면 지고, 끝난 뒤에는 예약이 남지 않는다", t => {
  const { game, clock, act, begin, tick, events } = play(t);
  begin();
  assert.ok(act(1, "resign"));
  assert.deepEqual([game.view(0).winner, game.view(0).reason, game.view(0).mine], [2, "resign", 2]);
  begin();
  game.stop();
  clock.stop();
  const count = events.length;
  tick(SETUP * 2);
  assert.equal(events.length, count);
});

test("입력한 정답을 DB와 서버 로그에 남기지 않는다", { timeout: 10000 }, async t => {
  const logs = [];
  for (const level of ["log", "info", "warn", "error"]) t.mock.method(console, level, (...args) => logs.push(args));
  const app = await startServer(t);
  const clients = await Promise.all([connectClient(t, app.url), connectClient(t, app.url)]);
  const states = clients.map(client => recordEvents(client, "game_state"));
  for (const client of clients) await dispatch(app, client, "join_queue", { games: ["profile"] });
  const act = async (player, request) => {
    await dispatch(app, clients[player], "game_action", { ...request, revision: states[player].at(-1)?.revision ?? 0 });
    await flushClients(app, ...clients);
  };
  await act(0, { action: "invite", kind: "profile" });
  await act(1, { action: "accept" });
  await act(0, { action: "answers", answers: mine[0] });
  await act(1, { action: "answers", answers: mine[1] });
  await act(0, { action: "guess", text: "여" });
  assert.equal(states[1].at(-1).results[0].correct, true);

  const tables = app.store.database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  const saved = JSON.stringify(tables.map(({ name }) => app.store.database.prepare(`SELECT * FROM "${name}"`).all()));
  for (const text of ["INFP", "ESTJ", "김수달", "박너구리"]) {
    assert.ok(!saved.includes(text));
    assert.ok(!JSON.stringify(logs).includes(text));
  }
});
