import assert from "node:assert/strict";
import test from "node:test";
import { createGame } from "../game.mjs";
import { forbiddenMoves, gomokuWin } from "../renju.mjs";

function position(black, white = []) {
  const board = Array(225).fill(0);
  for (const p of black) board[p] = 1;
  for (const p of white) board[p] = 2;
  return board;
}

test("33과 끊어진 삼, 막힌 삼, 판 가장자리를 구별한다", () => {
  assert.equal(forbiddenMoves(position([111,113,97,127]))[112], "33");
  assert.equal(forbiddenMoves(position([110,113,96,128]))[112], "33");
  assert.equal(forbiddenMoves(position([111,113,97,127],[110]))[112], undefined);
  assert.equal(forbiddenMoves(position([105,107,91,121]))[106], undefined);
  assert.equal(forbiddenMoves(position([111,113]))[112], undefined);
});

test("연장하면 장목·44·33이 되는 가짜 삼은 세지 않는다", () => {
  // 가로 110,112,113은 111에서만 열린 사가 된다.
  const cross = [110,113,97,127];
  for (const extra of [[66,81,96,126,141],[81,96,126],[96,126,95]]) {
    const board = position([...cross,...extra]);
    const original = [...board];
    assert.equal(forbiddenMoves(board)[112], undefined);
    assert.deepEqual(board, original);
  }
});

test("열린 사 하나와 서로 다른 두 개의 사를 구별한다", () => {
  assert.equal(forbiddenMoves(position([110,111,113]))[112], undefined);
  assert.equal(forbiddenMoves(position([110,111,113,82,97,127]))[112], "44");
  assert.equal(forbiddenMoves(position([108,110,111,114]))[112], "44");
});

test("흑 장목은 금수, 백 장목은 승리, 흑의 동시 오목은 승리 우선", () => {
  const long = [109,110,111,113,114];
  assert.equal(forbiddenMoves(position(long))[112], "장목");
  assert.deepEqual(gomokuWin(position([...long,112]),112), []);
  assert.equal(gomokuWin(position([], [...long,112]),112).length, 6);
  const both = position([...long,82,97,127,142]);
  assert.equal(forbiddenMoves(both)[112], undefined);
  both[112] = 1;
  assert.deepEqual(gomokuWin(both,112), [82,97,112,127,142]);
});

test("중앙 첫 수, 양쪽 금수 동기화, 금수 거부 후 차례 유지, 백의 같은 자리 착수", () => {
  const game = createGame();
  const act = (p,action,at) => game.update(p,{kind:"gomoku",action,at,revision:game.view(p).revision});
  assert.ok(act(0,"invite"));
  assert.ok(act(1,"accept"));
  assert.equal(act(0,"move",111),false);
  [112,0,114,2,98,4,128,6].forEach((at,i)=>assert.ok(act(i%2,"move",at)));
  const before = game.view(0);
  assert.equal(before.forbidden[113],"33");
  assert.deepEqual(game.view(1).forbidden,before.forbidden);
  assert.equal(act(0,"move",113),false);
  assert.equal(game.view(0).revision,before.revision);
  assert.equal(game.view(0).board[113],0);
  assert.ok(act(0,"move",30));
  assert.equal(game.view(1).forbidden,undefined);
  assert.ok(act(1,"move",113));
});
