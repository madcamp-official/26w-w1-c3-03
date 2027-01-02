import assert from "node:assert/strict";
import test from "node:test";
import { gomokuMove, ticMove } from "../src/screens/soloAi.ts";
import { createBoard } from "../../server/games/board.mjs";

// first와 second가 번갈아 두어 끝난 상태를 돌려준다. 규칙은 서버 코드로 확인한다.
function match(kind, first, second) {
  const engine = createBoard(kind);
  let state = { host: 0, phase: "play", ...engine.start() };
  while (state.phase === "play") {
    const player = state.turn - 1;
    const at = [first, second][player](state.board, state.turn, state.forbidden);
    const result = engine.act(state, player, { action: "move", at });
    assert.ok(result, `${kind}: ${at}에는 둘 수 없다`);
    state = result.state;
  }
  return state;
}
const random = board => { const left = board.flatMap((v, i) => v ? [] : [i]); return left[Math.floor(Math.random() * left.length)]; };

test("틱택토: 이길 자리와 막을 자리를 놓치지 않는다", () => {
  assert.equal(ticMove([2, 2, 0, 1, 1, 0, 0, 0, 0], 2, 0), 2);
  assert.equal(ticMove([2, 0, 0, 1, 1, 0, 0, 0, 0], 2, 0), 5);
});

test("틱택토: 실수하지 않으면 지지 않고, 실력이 낮으면 이길 수 있다", () => {
  const best = (board, me) => ticMove(board, me, 1), easy = (board, me) => ticMove(board, me, 0);
  for (let i = 0; i < 60; i++) {
    assert.notEqual(match("tic", random, best).winner, 1);
    assert.equal(match("tic", best, best).winner, 0);
  }
  assert.ok(Array.from({ length: 60 }, () => match("tic", best, easy).winner).includes(1));
});

test("오목: 금수를 피해 끝까지 두고 아무 데나 두는 상대는 이긴다", () => {
  const ai = (board, me, forbidden) => gomokuMove(board, me, forbidden);
  const legal = (board, me, forbidden = {}) => {
    if (!board.some(Boolean)) return 112;
    for (;;) { const at = random(board); if (!forbidden[at]) return at; }
  };
  for (let i = 0; i < 8; i++) {
    assert.equal(match("gomoku", ai, legal).winner, 1);
    assert.equal(match("gomoku", legal, ai).winner, 2);
    match("gomoku", ai, ai);
  }
});

test("오목: 네 개를 완성하고, 상대의 넷을 막는다", () => {
  const row = (color, from, count) => { const board = Array(225).fill(0); for (let i = 0; i < count; i++) board[from + i] = color; return board; };
  assert.ok([109, 114].includes(gomokuMove(row(2, 110, 4), 2)));
  assert.ok([109, 114].includes(gomokuMove(row(1, 110, 4), 2)));
});
