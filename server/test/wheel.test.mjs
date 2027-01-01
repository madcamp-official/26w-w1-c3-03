import { test } from "node:test";
import assert from "node:assert/strict";
import { createGameSession } from "../gameSession.mjs";
import { createChatClock } from "../chatClock.mjs";

function room(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const clock = createChatClock(Date.now(), () => {});
  const events = [];
  const game = createGameSession(clock, view => events.push([view(0), view(1)]));
  const send = (player, action, items, revision = game.view(player).revision) =>
    game.update(player, { revision, action, items, kind: "wheel" });
  assert.ok(send(1, "invite"));
  assert.ok(send(0, "accept"));
  return { send, game, clock, events };
}
const a = ["냉면", "초밥", "돈가스"];
const b = ["국밥", "초밥", "김밥"];

test("메뉴는 각자 세 개만 고르며 상대가 제출하기 전에는 공개되지 않는다", t => {
  const { send, game } = room(t);
  for (const invalid of [null, ["a"], ["a"," A ","b"], ["a","b"," "], ["a",1,"b"], ["a","b","x".repeat(13)]]) {
    assert.equal(send(0, "submitMenus", invalid), false);
  }
  assert.ok(send(0, "submitMenus", a));
  assert.equal(send(0, "submitMenus", b), false);
  assert.equal(send(0, "spin"), false);
  assert.equal(send(1, "move"), false);
  assert.ok(game.view(1).partnerReady);
  assert.ok(!JSON.stringify(game.view(1)).includes("냉면"));
});

test("동시 확정과 중복 메뉴를 반영하고 두 사용자가 같은 결과를 한 번만 받는다", t => {
  const { send, game, clock, events } = room(t);
  const rev = game.view(1).revision;
  assert.ok(send(1, "submitMenus", b, rev));
  assert.ok(send(0, "submitMenus", a, rev));
  assert.deepEqual(game.view(1).items, [...a,...b]);
  assert.ok(send(1, "spin"));
  assert.equal(send(0, "spin"), false);
  assert.equal(send(0, "resign"), false);
  t.mock.timers.tick(3399);
  assert.equal(clock.expiresAt, Infinity);
  t.mock.timers.tick(1);
  const [left,right] = events.at(-1);
  assert.equal(left.phase, "over");
  assert.ok(left.items[left.index]);
  assert.equal(left.index, right.index);
  assert.deepEqual(left.items,right.items);
  assert.equal(clock.expiresAt, Date.now() + 120000);
  assert.ok(send(0, "invite"));
});

test("룰렛 취소와 방 종료 시 대기 상태와 예약을 정리한다", t => {
  const { send, game, clock, events } = room(t);
  assert.ok(send(1, "resign"));
  assert.equal(game.view(0).phase, "idle");
  assert.ok(Number.isFinite(clock.expiresAt));
  send(0, "invite"); send(1, "accept");
  send(0, "submitMenus", a); send(1, "submitMenus", b); send(0, "spin");
  game.stop();
  const count = events.length;
  t.mock.timers.tick(5000);
  assert.equal(events.length, count);
});
