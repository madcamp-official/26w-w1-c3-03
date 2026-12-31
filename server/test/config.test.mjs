import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { readRoomDurationMs } from "../config.mjs";
import { startServer, connectClient, matchPair, dispatch } from "./helpers.mjs";

test("환경변수로 설정한 300초가 시간 전송·조회·메시지 허용·만료에 함께 적용된다", { timeout: 10000 }, async (t) => {
  let currentTime = 1_800_000_000_000;
  const previous = process.env.ROOM_DURATION_SECONDS;
  let app;
  try {
    process.env.ROOM_DURATION_SECONDS = "300";
    // undefined를 전달해 테스트용 기본값 대신 실제 환경변수 설정 경로를 사용한다.
    app = await startServer(t, { roomDurationMs: undefined, now: () => currentTime });
  } finally {
    if (previous === undefined) delete process.env.ROOM_DURATION_SECONDS;
    else process.env.ROOM_DURATION_SECONDS = previous;
  }
  const first = await connectClient(t, app.url);
  const second = await connectClient(t, app.url);
  const firstTime = once(first, "room_time");
  await matchPair(app, first, second);
  const [initial] = await firstTime;
  assert.equal(initial.remainingMs, 300000);
  assert.equal(initial.expiresAt - initial.startedAt, 300000);

  currentTime += 120000;
  const received = once(second, "new_message");
  await dispatch(app, first, "send_message", { text: "120초 후에도 대화 가능" });
  const [message] = await received;
  assert.equal(message.text, "120초 후에도 대화 가능");
  const timing = await first.timeout(2000).emitWithAck("get_room_time");
  assert.equal(timing.data.remainingMs, 180000);

  const expired = once(second, "room_expired");
  currentTime = initial.expiresAt;
  await dispatch(app, first, "send_message", { text: "300초 만료 후 전송" });
  await expired;
  assert.equal(app.state.rooms.size, 0);
  assert.equal(app.store.database.prepare("SELECT count(*) AS count FROM messages").get().count, 1);
  assert.equal(app.store.database.prepare("SELECT ended_at FROM rooms").get().ended_at, initial.expiresAt);
});

test("잘못된 시간 설정은 즉시 만료나 타이머 오버플로를 일으키기 전에 거절한다", () => {
  for (const value of ["", "0", "-1", "1.5", "abc", "Infinity", "2147484", " 120 "]) {
    assert.throws(() => readRoomDurationMs({ ROOM_DURATION_SECONDS: value }), /ROOM_DURATION_SECONDS/);
  }
});
