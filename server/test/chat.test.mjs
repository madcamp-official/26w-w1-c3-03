import catalog from "../catalog.json" with { type: "json" };
import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { USER_STATUS } from "../state.mjs";
import {
  startServer, connectClient, dispatch, flushClients, matchPair, recordEvents,
} from "./helpers.mjs";

async function setup(t, count) {
  const app = await startServer(t);
  const clients = await Promise.all(
    Array.from({ length: count }, () => connectClient(t, app.url)),
  );
  return { app, clients };
}

const options = { timeout: 10000 };

test("매칭 120초 후 양쪽을 종료하고 즉시 재매칭할 수 있다", options, async t => {
  const { app, clients: [a, b] } = await setup(t, 2);
  // Socket.IO 자체의 타이머는 실제 시간으로 유지한다.
  const schedule = globalThis.setTimeout;
  let expire;
  const timer = t.mock.method(globalThis, "setTimeout", (callback, delay, ...args) => {
    if (delay !== 120000) return schedule(callback, delay, ...args);
    expire = callback;
    return schedule(callback, delay, ...args);
  });
  const expired = [a, b].map(client => recordEvents(client, "room_expired"));
  const [match] = await matchPair(app, a, b);
  timer.mock.restore();
  const [room] = app.state.rooms.values();
  assert.equal(room.expiresAt - match.startedAt, 120000);
  await dispatch(app, a, "send_message", { text: "마지막 메시지" });
  await flushClients(app, a, b);
  assert.equal(app.state.rooms.size, 1);
  expire();
  assert.equal(app.state.rooms.size, 0);
  const messages = recordEvents(b, "new_message");
  await dispatch(app, a, "send_message", { text: "늦은 메시지" });
  await flushClients(app, a, b);
  assert.deepEqual(messages, []);
  assert.deepEqual(expired, [[match.startedAt + 120000], [match.startedAt + 120000]]);
  await matchPair(app, a, b);
  assert.equal(app.state.rooms.size, 1);
});

test("waiting 다음에 matched를 보내고 서로 다른 별명으로 두 명을 매칭한다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t, 2);
  const order = [[], []];
  [first, second].forEach((client, index) => {
    client.on("waiting", () => order[index].push("waiting"));
    client.on("matched", () => order[index].push("matched"));
  });
  const [firstInfo, secondInfo] = await matchPair(app, first, second);

  assert.deepEqual(order, [["waiting", "matched"], ["waiting", "matched"]]);
  assert.notEqual(firstInfo.myNickname, firstInfo.partnerNickname);
  assert.equal(typeof firstInfo.myNickname, "string");
  assert.deepEqual(secondInfo, {
    startedAt: firstInfo.startedAt,
    topicOffset: firstInfo.topicOffset,
    myNickname: firstInfo.partnerNickname,
    partnerNickname: firstInfo.myNickname,
  });
  assert.equal(app.state.rooms.size, 1);
  assert.equal(app.state.waitingQueue.size, 0);
  const firstUser = app.state.users.get(first.id);
  assert.equal(firstUser.status, USER_STATUS.CHATTING);
  assert.equal(app.state.users.get(second.id).roomId, firstUser.roomId);
  assert.deepEqual(app.io.of("/").adapter.rooms.get(firstUser.roomId),
    new Set([first.id, second.id]));
});

test("중복 매칭 요청은 한 번만 등록되고 자기 자신과 매칭되지 않는다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t, 2);
  const waiting = recordEvents(first, "waiting");
  const matched = recordEvents(first, "matched");
  for (let index = 0; index < 5; index++) await dispatch(app, first, "join_queue");
  await flushClients(app, first);

  assert.equal(waiting.length, 1);
  assert.equal(matched.length, 0);
  assert.equal(app.state.waitingQueue.size, 1);
  assert.equal(app.state.rooms.size, 0);
  await matchPair(app, first, second);
  assert.equal(matched.length, 1);
  assert.equal(app.state.rooms.size, 1);
});

test("세 명 중 두 명만 매칭되고 채팅 중 재등록은 무시된다", options, async (t) => {
  const { app, clients: [first, second, third] } = await setup(t, 3);
  await matchPair(app, first, second);
  const roomId = app.state.users.get(first.id).roomId;
  await dispatch(app, third, "join_queue");
  await dispatch(app, first, "join_queue");

  assert.equal(app.state.rooms.size, 1);
  assert.equal(app.state.users.get(first.id).roomId, roomId);
  assert.equal(app.state.users.get(third.id).status, USER_STATUS.WAITING);
  assert.deepEqual([...app.state.waitingQueue], [third.id]);
});

test("대기 취소한 사용자는 이후 매칭 대상에서 제외된다", options, async (t) => {
  const { app, clients: [first, second, third] } = await setup(t, 3);
  const firstMatches = recordEvents(first, "matched");
  await dispatch(app, first, "join_queue");
  await dispatch(app, first, "leave_queue");
  await dispatch(app, first, "leave_queue");
  await matchPair(app, second, third);
  await flushClients(app, first);

  assert.equal(firstMatches.length, 0);
  assert.equal(app.state.users.get(first.id).status, USER_STATUS.IDLE);
  assert.equal(app.state.waitingQueue.has(first.id), false);
});

test("대기 중 연결 해제는 대기열과 사용자 목록을 정리한다", options, async (t) => {
  const { app, clients: [first, second, third] } = await setup(t, 3);
  await dispatch(app, first, "join_queue");
  const firstId = first.id;
  const disconnected = once(app.io.sockets.sockets.get(firstId), "disconnect");
  first.disconnect();
  await disconnected;
  await matchPair(app, second, third);

  assert.equal(app.state.users.has(firstId), false);
  assert.equal(app.state.waitingQueue.has(firstId), false);
  assert.equal(app.state.rooms.size, 1);
});

test("취소보다 매칭이 먼저 처리되면 leave_room으로 방을 정리할 수 있다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t, 2);
  await matchPair(app, first, second);
  const partnerLeft = once(second, "partner_left");
  await dispatch(app, first, "leave_queue");
  assert.equal(app.state.rooms.size, 1);
  await dispatch(app, first, "leave_room");
  await partnerLeft;

  assert.equal(app.state.rooms.size, 0);
  assert.equal(app.state.users.get(second.id).status, USER_STATUS.IDLE);
});

test("양방향 메시지를 같은 순서로 한 번씩 전달하고 발신자 관점을 구분한다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t, 2);
  await matchPair(app, first, second);
  const firstMessages = recordEvents(first, "new_message");
  const secondMessages = recordEvents(second, "new_message");
  await dispatch(app, first, "send_message", { text: "  안녕하세요  " });
  await dispatch(app, second, "send_message", { text: "반가워요" });
  await dispatch(app, first, "send_message", { text: "세 번째 메시지" });
  await flushClients(app, first, second);

  for (const messages of [firstMessages, secondMessages]) {
    assert.deepEqual(messages.map((message) => message.text),
      ["안녕하세요", "반가워요", "세 번째 메시지"]);
  }
  assert.deepEqual(firstMessages.map((message) => message.sender), ["me", "partner", "me"]);
  assert.deepEqual(secondMessages.map((message) => message.sender), ["partner", "me", "partner"]);
  firstMessages.forEach((message, index) => {
    assert.equal(typeof message.sentAt, "number");
    assert.equal(message.sentAt, secondMessages[index].sentAt);
    assert.deepEqual(Object.keys(message).sort(), ["sender", "sentAt", "text"]);
  });
});

test("잘못된 메시지와 500자를 초과한 메시지는 전달하지 않는다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t, 2);
  await matchPair(app, first, second);
  const firstMessages = recordEvents(first, "new_message");
  const secondMessages = recordEvents(second, "new_message");
  await dispatch(app, first, "send_message");
  for (const payload of [null, {}, [], { text: 123 }, { text: " \t\n " },
    { text: "가".repeat(501) }, { text: "😀".repeat(251) }]) {
    await dispatch(app, first, "send_message", payload);
  }
  await flushClients(app, first, second);

  assert.equal(firstMessages.length, 0);
  assert.equal(secondMessages.length, 0);
});

test("500자 경계와 공백 제거는 프론트의 JavaScript 문자열 기준을 따른다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t, 2);
  await matchPair(app, first, second);
  const messages = recordEvents(second, "new_message");
  const texts = ["가".repeat(500), "😀".repeat(250), "ok"];
  await dispatch(app, first, "send_message", { text: texts[0] });
  await dispatch(app, first, "send_message", { text: texts[1] });
  await dispatch(app, first, "send_message", { text: " ".repeat(501) + texts[2] });
  await flushClients(app, second);

  assert.deepEqual(messages.map((message) => message.text), texts);
});

test("다른 방과 대기자에게 메시지가 새지 않고 입력한 roomId와 sender는 사용하지 않는다", options, async (t) => {
  const { app, clients } = await setup(t, 5);
  const [first, second, third, fourth, outsider] = clients;
  await matchPair(app, first, second);
  await matchPair(app, third, fourth);
  await dispatch(app, outsider, "join_queue");
  const messages = clients.map((client) => recordEvents(client, "new_message"));
  await dispatch(app, outsider, "send_message", {
    text: "침입", roomId: app.state.users.get(first.id).roomId,
  });
  await dispatch(app, first, "send_message", {
    text: "우리 방 메시지", roomId: app.state.users.get(third.id).roomId,
    sender: "partner",
  });
  await flushClients(app, ...clients);

  assert.deepEqual(messages.map((list) => list.length), [1, 1, 0, 0, 0]);
  assert.equal(messages[0][0].sender, "me");
  assert.equal(messages[1][0].sender, "partner");
});

test("방에 속하지 않은 idle 또는 waiting 사용자는 메시지를 보낼 수 없다", options, async (t) => {
  const { app, clients: [first] } = await setup(t, 1);
  const messages = recordEvents(first, "new_message");
  await dispatch(app, first, "send_message", { text: "방 없음" });
  await dispatch(app, first, "join_queue");
  await dispatch(app, first, "send_message", { text: "대기 중" });
  await flushClients(app, first);

  assert.equal(messages.length, 0);
});

test("퇴장은 방을 정리하고 상대에게 한 번만 알리며 종료 후 전송을 차단한다", options, async (t) => {
  const { app, clients: [first, second] } = await setup(t, 2);
  await matchPair(app, first, second);
  const roomId = app.state.users.get(first.id).roomId;
  const firstLeft = recordEvents(first, "partner_left");
  const secondLeft = recordEvents(second, "partner_left");
  const firstMessages = recordEvents(first, "new_message");
  const secondMessages = recordEvents(second, "new_message");
  await dispatch(app, first, "leave_room");
  await dispatch(app, first, "leave_room");
  await dispatch(app, first, "leave_queue");
  await dispatch(app, first, "send_message", { text: "종료 후" });
  await dispatch(app, second, "send_message", { text: "상대 종료 후" });
  await flushClients(app, first, second);

  assert.equal(firstLeft.length, 0);
  assert.equal(secondLeft.length, 1);
  assert.equal(app.state.rooms.size, 0);
  assert.equal(app.io.of("/").adapter.rooms.has(roomId), false);
  for (const client of [first, second]) {
    assert.deepEqual(app.state.users.get(client.id), { status: USER_STATUS.IDLE, roomId: null });
  }
  assert.equal(firstMessages.length + secondMessages.length, 0);
});

test("채팅 중 연결 해제는 방을 닫고 남은 사용자는 다시 매칭할 수 있다", options, async (t) => {
  const { app, clients: [first, second, third] } = await setup(t, 3);
  await matchPair(app, first, second);
  const firstId = first.id;
  const roomId = app.state.users.get(firstId).roomId;
  const disconnected = once(app.io.sockets.sockets.get(firstId), "disconnect");
  const partnerLeft = once(second, "partner_left");
  first.disconnect();
  await Promise.all([disconnected, partnerLeft]);

  assert.equal(app.state.users.has(firstId), false);
  assert.equal(app.state.rooms.has(roomId), false);
  assert.equal(app.io.of("/").adapter.rooms.has(roomId), false);
  assert.equal(app.state.users.get(second.id).status, USER_STATUS.IDLE);
  await matchPair(app, second, third);
  assert.equal(app.state.rooms.size, 1);
});

test("재매칭한 방은 이전 메시지를 재전송하지 않고 이전 상대에게 전달하지 않는다", options, async (t) => {
  const { app, clients: [first, second, third] } = await setup(t, 3);
  const firstMessages = recordEvents(first, "new_message");
  const secondMessages = recordEvents(second, "new_message");
  const thirdMessages = recordEvents(third, "new_message");
  await matchPair(app, first, second);
  await dispatch(app, second, "send_message", { text: "이전 방" });
  await dispatch(app, first, "leave_room");
  await matchPair(app, second, third);
  await dispatch(app, second, "send_message", { text: "새 방" });
  await flushClients(app, first, second, third);

  assert.deepEqual(firstMessages.map((message) => message.text), ["이전 방"]);
  assert.deepEqual(secondMessages.map((message) => message.text), ["이전 방", "새 방"]);
  assert.deepEqual(thirdMessages.map((message) => message.text), ["새 방"]);
});

test("같은 브라우저 탭은 건너뛰고 다른 사용자와 먼저 연결한다", options, async t => {
  const app = await startServer(t);
  const auth = { clientId: crypto.randomUUID() };
  const a = await connectClient(t, app.url, { auth });
  const b = await connectClient(t, app.url, { auth });
  const c = await connectClient(t, app.url);
  for (const client of [a, b, c]) await dispatch(app, client, "join_queue");
  assert.deepEqual([...app.state.waitingQueue], [b.id]);
  assert.equal(app.state.users.get(a.id).roomId, app.state.users.get(c.id).roomId);
});

test("시작 시각과 추천 주제를 공유하고 메시지와 무관하게 주제를 바꾼다", options, async t => {
  const { app, clients: [a, b] } = await setup(t, 2);
  const [first, second] = await matchPair(app, a, b);
  assert.equal(first.startedAt, second.startedAt);
  assert.equal(first.topicOffset, second.topicOffset);
  assert.ok(Number.isInteger(first.topicOffset));
  assert.ok(first.topicOffset >= 0 && first.topicOffset < catalog.topics.length);
  assert.ok(Number.isFinite(first.startedAt));
  const left = recordEvents(a, "topic_changed");
  const right = recordEvents(b, "topic_changed");
  const typing = recordEvents(b, "typing");
  await dispatch(app, a, "typing", true);
  for (const client of [a, b]) await dispatch(app, client, "change_topic", { revision: 0 });
  await dispatch(app, a, "send_message", { text: "안녕!" });
  await dispatch(app, b, "change_topic", { revision: 1 });
  await dispatch(app, b, "send_message", { text: "반가워요" });
  await dispatch(app, a, "change_topic", { revision: 2 });
  const count = catalog.topics.length;
  for (let revision = 3; revision < count * 2 - 1; revision++) {
    await dispatch(app, b, "change_topic", { revision });
  }
  await flushClients(app, a, b);
  assert.deepEqual(typing, [true]);
  assert.deepEqual(left.map(t => t.revision), Array.from({ length: count * 2 - 1 }, (_, i) => i + 1));
  const draws = [first.topicOffset, ...left.map(t => t.topicIndex)];
  const expected = new Set(catalog.topics.keys());
  assert.deepEqual(new Set(draws.slice(0, count)), expected);
  assert.deepEqual(new Set(draws.slice(count)), expected);
  assert.notEqual(draws[count - 1], draws[count]);
  assert.deepEqual(left, right);
});
