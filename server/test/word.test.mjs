import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { createChatClock } from "../chatClock.mjs";
import { createGame, sharedGames } from "../game.mjs";
import { createGameSession } from "../gameSession.mjs";
import { colorMarks, toJamo } from "../games/jamo.mjs";
import rules from "../games/rules.json" with { type: "json" };
import { words } from "../games/words.mjs";

const format = new RegExp(rules.word.pattern);
const byJamo = new Map(words.map(word => [toJamo(word), word]));

function play(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const events = [];
  const clock = createChatClock(Date.now(), () => events.push("expired"));
  const game = createGameSession(clock, (view, ms) => events.push([view(0), view(1), ms]), ["word"]);
  const act = (player, action, text, revision = game.view(player).revision) =>
    game.update(player, { action, text, kind: "word", revision });
  const tick = ms => t.mock.timers.tick(ms);
  const start = () => { assert.ok(act(1, "invite")); assert.ok(act(0, "accept")); tick(3000); };
  // 공개된 색만으로 목록에서 정답을 좁혀 간다.
  const solve = player => {
    let left = [...byJamo.keys()];
    for (;;) {
      const [text] = left;
      tick(700);
      assert.ok(act(player, "guess", text));
      const { marks } = game.view(player).guesses.at(-1);
      if (marks.every(mark => mark === 2)) return text;
      left = left.filter(answer => answer !== text && String(colorMarks(text, answer)) === String(marks));
    }
  };
  return { events, clock, game, act, tick, start, solve };
}

test("쌍자음, 겹모음, 겹받침을 자판에 있는 자모로 나눈다", () => {
  for (const [word, jamo] of [["오늘", "ㅇㅗㄴㅡㄹ"], ["까치", "ㄱㄱㅏㅊㅣ"], ["수박", "ㅅㅜㅂㅏㄱ"],
    ["왜", "ㅇㅗㅏㅣ"], ["웨", "ㅇㅜㅓㅣ"], ["얘", "ㅇㅑㅣ"], ["의", "ㅇㅡㅣ"], ["닭", "ㄷㅏㄹㄱ"], ["값", "ㄱㅏㅂㅅ"],
    ["밖", "ㅂㅏㄱㄱ"], ["있", "ㅇㅣㅅㅅ"], ["힣", "ㅎㅣㅎ"]]) assert.equal(toJamo(word), jamo);
});

test("중복된 자모는 정답에 있는 개수만큼만, 자리까지 맞은 칸부터 칠한다", () => {
  for (const [answer, text, marks] of [
    ["수박", "ㄱㅏㅂㅏㅇ", [1, 0, 2, 2, 0]],
    ["수박", "ㅅㅜㅂㅏㄱ", [2, 2, 2, 2, 2]],
    ["까치", "ㄱㅏㄱㅏㄱ", [2, 1, 1, 0, 0]],
    ["오늘", "ㅂㅏㅈㅣㅁ", [0, 0, 0, 0, 0]],
  ]) assert.deepEqual(colorMarks(text, toJamo(answer)), marks);
});

test("모든 단어가 자모 5칸이고 서로 겹치지 않으며 입력할 수 있다", () => {
  assert.ok(words.length >= 200);
  assert.equal(new Set(words).size, words.length);
  assert.equal(byJamo.size, words.length);
  for (const [jamo, word] of byJamo) {
    assert.match(word, /^[가-힣]+$/);
    assert.equal(jamo.length, rules.word.length, word);
    assert.match(jamo, format, word);
  }
});

test("글자로 조합되는 입력만 받는다", () => {
  const syllables = new Set();
  for (let code = 0xac00; code <= 0xd7a3; code++) syllables.add(toJamo(String.fromCharCode(code)));
  for (const jamo of syllables) assert.match(jamo, format);
  // 실제 글자를 이어 붙여 만들 수 있는지와 정규식의 결과가 항상 같아야 한다.
  const composable = text => !text || Array.from(text, (_, i) => i + 1)
    .some(size => syllables.has(text.slice(0, size)) && composable(text.slice(size)));
  const jamo = "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎㅏㅑㅓㅕㅗㅛㅜㅠㅡㅣ";
  let seed = 7, accepted = 0;
  for (let i = 0; i < 40000; i++) {
    const text = Array.from({ length: 5 }, () => jamo[(seed = seed * 48271 % 2147483647) % jamo.length]).join("");
    assert.equal(format.test(text), composable(text), text);
    accepted += format.test(text);
  }
  assert.ok(accepted > 1000);
  for (const text of ["ㅏㅓㅗㅜㅣ", "ㄱㄴㄷㄹㅁ", "ㅏㄱㅏㄱㅏ", "ㄱㅏㄷㄷㄷ"]) assert.doesNotMatch(text, format);
});

test("잘못된 입력은 거부하고 같은 버전의 추측은 둘 다 반영하며 진행 중에는 정답을 숨긴다", t => {
  const { game, act, start, tick } = play(t);
  start();
  for (const text of [undefined, 5, "", "수박", "ㅅㅜㅂㅏ", "ㅅㅜㅂㅏㄱㅅ", "ㅏㅓㅗㅜㅣ", "ㅅㅐㅇㅜㄱ", "ㄲㅏㅊㅣㄱ", ["ㅅ", "ㅜ", "ㅂ", "ㅏ", "ㄱ"]]) {
    assert.equal(act(0, "guess", text), false);
  }
  const { revision } = game.view(0);
  // 목록에 없는 답이라 정답이 될 수 없다.
  const [x, y] = ["ㅋㅑㅋㅛㅋ", "ㅍㅠㅍㅑㅍ"];
  assert.ok(act(0, "guess", x, revision));
  assert.ok(act(1, "guess", y, revision));
  assert.equal(act(0, "guess", y), false); // 0.7초 안
  for (const [player, mine, theirs] of [[0, x, y], [1, y, x]]) {
    const view = game.view(player);
    assert.deepEqual(view.guesses.map(g => g.text), [mine]);
    assert.equal(view.guesses[0].marks.length, 5);
    assert.equal(view.partnerCount, 1);
    assert.equal(view.revision, revision);
    for (const key of ["answer", "partnerGuesses", "guessedAt", "host"]) assert.equal(key in view, false);
    assert.equal(JSON.stringify(view).includes(theirs), false);
    assert.equal(words.some(word => JSON.stringify(view).includes(word)), false);
  }
  tick(700);
  assert.ok(act(0, "guess", y));
});

test("먼저 맞힌 사람이 이기고 정답은 글자로 공개하며 3분이 지나면 무승부다", t => {
  const { game, act, start, solve, tick, events } = play(t);
  start();
  const { revision } = game.view(1);
  const jamo = solve(1);
  assert.equal(act(0, "guess", jamo, revision), false);
  for (const player of [0, 1]) {
    const view = game.view(player);
    assert.equal(view.phase, "over");
    assert.equal(view.winner, 1);
    assert.equal(view.answer, byJamo.get(jamo));
  }
  start();
  tick(1000);
  assert.ok(act(0, "guess", "ㅋㅑㅋㅛㅋ"));
  assert.equal(game.view(0).turnRemainingMs, 179000);
  tick(178999);
  assert.equal(game.view(0).phase, "play");
  tick(1);
  assert.equal(events.at(-1)[0].reason, "timeout");
  assert.equal(events.at(-1)[0].winner, 0);
  assert.ok(words.includes(events.at(-1)[0].answer));
});

test("한 방에서는 목록을 다 쓸 때까지 같은 단어를 내지 않는다", () => {
  const game = createGame(["word"]);
  const act = (player, action) => assert.ok(game.update(player, { action, kind: "word", revision: game.view(player).revision }));
  const next = () => {
    act(0, "invite");
    act(1, "accept");
    act(0, "resign");
    return game.view(0).answer;
  };
  assert.deepEqual(new Set(words.map(next)), new Set(words));
  assert.ok(words.includes(next())); // 다 쓰면 처음부터 다시 낸다.
});

test("숫자야구만 아는 화면과 매칭되면 단어 맞추기를 초대할 수 없다", () => {
  const both = ["baseball", "word"];
  assert.deepEqual(sharedGames(both, ["word", "baseball"]), both);
  const shared = sharedGames(both, ["baseball"]);
  assert.deepEqual(shared, ["baseball"]);
  assert.equal(createGame(shared).update(0, { action: "invite", kind: "word", revision: 0 }), false);
});

test("화면 코드는 단어 목록을 불러오지 않는다", () => {
  const src = new URL("../../client/src/", import.meta.url);
  for (const name of readdirSync(src, { recursive: true })) {
    if (/\.tsx?$/.test(name)) assert.doesNotMatch(readFileSync(new URL(name.replaceAll("\\", "/"), src), "utf8"), /words\.mjs|word\.mjs/);
  }
});
