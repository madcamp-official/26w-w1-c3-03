import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatClock } from "../chatClock.mjs";
import { createGame, sharedGames } from "../game.mjs";
import { createGameSession } from "../gameSession.mjs";
import { startServer, connectClient, dispatch, flushClients, recordEvents } from "./helpers.mjs";

const LIMIT = 180000;
const all = [];
for (const a of "123456789") for (const b of "123456789") for (const c of "123456789") {
  if (new Set([a, b, c]).size === 3) all.push(a + b + c);
}

// 정답은 밖에서 볼 수 없으므로 공개된 추측 결과만으로 좁혀 간다.
function solve(guess) {
  let left = all;
  for (;;) {
    const [text] = left;
    const marks = guess(text);
    if (marks[0] === 3) return text;
    left = left.filter(candidate => {
      const strikes = [...text].filter((d, i) => d === candidate[i]).length;
      const hits = [...text].filter(d => candidate.includes(d)).length;
      return strikes === marks[0] && hits - strikes === marks[1];
    });
  }
}

function play(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const events = [];
  const clock = createChatClock(Date.now(), () => events.push("expired"));
  const game = createGameSession(clock, (view, ms) => events.push([view(0), view(1), ms]), ["baseball"]);
  const act = (player, action, text, revision = game.view(player).revision) =>
    game.update(player, { action, text, kind: "baseball", revision });
  const tick = ms => t.mock.timers.tick(ms);
  const start = () => { assert.ok(act(1, "invite")); assert.ok(act(0, "accept")); tick(3000); };
  const guess = player => text => {
    tick(700);
    assert.ok(act(player, "guess", text));
    return game.view(player).guesses.at(-1).marks;
  };
  // 모두 오답인 판이 나올 때까지 새로 시작한다.
  const startWrong = guesses => {
    do {
      start();
      for (const [player, text] of guesses) {
        if (game.view(0).phase === "play") assert.ok(act(player, "guess", text, game.view(0).match));
      }
    } while (game.view(0).phase !== "play");
  };
  return { events, clock, game, act, tick, start, startWrong, guess };
}

test("동시에 보낸 추측을 모두 반영하고 진행 중에는 정답과 상대의 추측을 숨긴다", t => {
  const { game, startWrong } = play(t);
  const [x, y] = ["123", "456"];
  startWrong([[0, x], [1, y]]); // 둘 다 수락 직후의 버전으로 보낸다.
  const { revision, match } = game.view(0);
  assert.equal(match, revision);
  for (const [player, mine, theirs] of [[0, x, y], [1, y, x]]) {
    const view = game.view(player);
    assert.deepEqual(view.guesses.map(g => g.text), [mine]);
    assert.equal(view.partnerCount, 1);
    assert.equal(view.revision, revision);
    for (const key of ["answer", "partnerGuesses", "guessedAt", "host"]) assert.equal(key in view, false);
    assert.equal(JSON.stringify(view).includes(theirs), false);
  }
});

test("먼저 처리된 정답만 이기고 늦은 추측은 무시하며 끝나면 모두 공개한다", t => {
  const { game, act, start, guess, tick } = play(t);
  start();
  const { revision, match } = game.view(0);
  const answer = solve(guess(0));
  assert.equal(act(1, "guess", answer, revision), false);
  tick(1000);
  assert.equal(act(1, "guess", answer), false);
  for (const player of [0, 1]) {
    const view = game.view(player);
    assert.equal(view.phase, "over");
    assert.equal(view.answer, answer);
    assert.equal(view.winner, 2); // 초대한 사람은 1번 참가자다.
    assert.equal(view.revision, revision + 1);
    assert.equal(view.match, match);
  }
  assert.deepEqual(game.view(1).partnerGuesses, game.view(0).guesses);
  assert.deepEqual(game.view(1).guesses, []);
  start();
  assert.deepEqual(game.view(0).guesses, []);
  assert.notEqual(game.view(0).match, match);
  assert.equal("answer" in game.view(0), false);
});

test("잘못된 형식과 0.7초 안에 다시 보낸 추측을 거부한다", t => {
  const { act, start, startWrong, tick } = play(t);
  start();
  for (const text of [undefined, null, 123, ["1", "2", "3"], "", "12", "1234", "112", "120", "12a", " 123", "１２３"]) {
    assert.equal(act(0, "guess", text), false);
  }
  assert.equal(act(0, "move"), false);
  assert.equal(act(0, "timeout"), false);
  assert.ok(act(0, "resign"));
  startWrong([[0, "123"], [1, "789"]]); // 상대의 간격은 따로 센다.
  tick(699);
  assert.equal(act(0, "guess", "456"), false);
  tick(1);
  assert.ok(act(0, "guess", "456"));
});

test("추측을 여러 번 해도 3분에 한 번만 무승부로 끝나고 채팅 시간이 이어진다", t => {
  const { game, act, startWrong, tick, events, clock } = play(t);
  const wrong = "123";
  startWrong([[0, wrong]]);
  const left = events.at(-1)[2];
  const endsIn = game.view(0).turnRemainingMs;
  assert.equal(endsIn, LIMIT);
  for (let guesses = 0; guesses < 20; guesses++) {
    tick(1000);
    assert.ok(act(0, "guess", wrong));
    assert.equal(game.view(1).turnRemainingMs, endsIn - 1000 * (guesses + 1));
  }
  tick(endsIn - 20000 - 1);
  assert.equal(game.view(0).phase, "play");
  assert.equal(clock.expiresAt, Infinity);
  tick(1);
  const [a, b, ms] = events.at(-1);
  for (const view of [a, b]) {
    assert.equal(view.phase, "over");
    assert.equal(view.reason, "timeout");
    assert.equal(view.winner, 0);
    assert.match(view.answer, /^[1-9]{3}$/);
    assert.equal(view.turnRemainingMs, undefined);
  }
  assert.equal(ms, left);
  assert.equal(clock.expiresAt, Date.now() + left);
  const count = events.length;
  tick(left - 1);
  assert.equal(events.length, count);
  tick(1);
  assert.equal(events.at(-1), "expired");
});

test("타이머가 밀려도 마감 이후의 추측을 거부하고 무승부로 끝낸다", t => {
  const { game, act, start, events } = play(t);
  start();
  const count = events.length;
  t.mock.timers.setTime(Date.now() + LIMIT);
  assert.equal(act(0, "guess", "123"), false);
  assert.equal(game.view(0).winner, 0);
  assert.deepEqual(game.view(0).guesses, []);
  assert.equal(events.length, count + 1);
});

test("정답·기권·퇴장 뒤에는 제한 시간 예약이 남지 않는다", t => {
  const { game, clock, act, start, guess, tick, events } = play(t);
  start();
  solve(guess(1));
  start();
  tick(LIMIT - 1);
  assert.equal(game.view(0).phase, "play"); // 지난 판의 예약이 이번 판을 끝내지 않는다.
  assert.ok(act(0, "resign"));
  assert.equal(game.view(1).winner, 1);
  assert.equal(game.view(1).reason, "resign");
  assert.match(game.view(1).answer, /^[1-9]{3}$/);
  start();
  game.stop();
  clock.stop();
  const count = events.length;
  tick(LIMIT * 2);
  assert.equal(events.length, count);
});

test("정답은 서로 다른 1~9 세 자리로 골고루 나온다", () => {
  const seen = new Set();
  for (let i = 0; i < 3000; i++) {
    const game = createGame(["baseball"]);
    const act = (player, action) => game.update(player, { action, kind: "baseball", revision: game.view(player).revision });
    act(0, "invite");
    act(1, "accept");
    act(0, "resign");
    const { answer } = game.view(0);
    assert.ok(all.includes(answer));
    seen.add(answer);
  }
  assert.ok(seen.size > 450);
});

test("두 화면이 모두 지원하는 새 게임만 고른다", () => {
  assert.deepEqual(sharedGames(["baseball"], ["baseball", "word"]), ["baseball"]);
  for (const other of [undefined, null, "baseball", { includes: () => true }, [], ["word", "__proto__"], [["baseball"]]]) {
    assert.deepEqual(sharedGames(["baseball"], other), []);
  }
});

test("이전 화면과 매칭되면 새 게임을 알리지 않고 초대도 거부한다", { timeout: 10000 }, async t => {
  for (const [games, expected] of [[undefined, undefined], [["baseball", "nope"], ["baseball"]]]) {
    const app = await startServer(t);
    const [a, b] = await Promise.all([connectClient(t, app.url), connectClient(t, app.url)]);
    const [left, right] = [a, b].map(client => recordEvents(client, "matched"));
    const states = recordEvents(b, "game_state");
    await dispatch(app, a, "join_queue", { cat: 0, games: ["baseball"] });
    await dispatch(app, b, "join_queue", games && { cat: 1, games });
    await flushClients(app, a, b);
    assert.deepEqual(left[0].games, expected);
    assert.deepEqual(right[0].games, expected);
    await dispatch(app, a, "game_action", { action: "invite", kind: "baseball", revision: 0 });
    await flushClients(app, a, b);
    assert.equal(states.length, expected ? 1 : 0);
    // 기존 게임은 어느 쪽이든 할 수 있다.
    await dispatch(app, a, "game_action", { action: expected ? "cancel" : "invite", kind: "tic", revision: states.length });
    await flushClients(app, a, b);
    assert.equal(states.at(-1).phase, expected ? "idle" : "invite");
  }
});
