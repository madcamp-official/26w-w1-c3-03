import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { test } from "node:test";
import { io as createClient } from "socket.io-client";
import { createChatStore } from "../db/store.mjs";
import { USER_STATUS } from "../state.mjs";
import {
  startServer, connectClient, dispatch, flushClients, matchPair, recordEvents,
} from "./helpers.mjs";

const options = { timeout: 10000 };

function makeTempDirectory() {
  const root = realpathSync(tmpdir());
  const directory = mkdtempSync(join(root, "campfire-db-"));
  return {
    directory,
    cleanup() {
      // 삭제 범위는 이 테스트가 생성한 임시 폴더로 한정한다.
      if (dirname(realpathSync(directory)) !== root) throw new Error("Unexpected temporary path");
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

async function setup(t, count = 2, serverOptions = {}) {
  const errors = [];
  const app = await startServer(t, { logger: { error: (line) => errors.push(line) }, ...serverOptions });
  const clientIds = Array.from({ length: count }, () => randomUUID());
  const clients = await Promise.all(clientIds.map((clientId) => connectClient(t, app.url, {
    auth: { clientId },
  })));
  return { app, clients, clientIds, errors, db: app.store.database };
}

test("방과 두 참여자를 저장하고 브라우저 ID는 해시로만 남긴다", options, async (t) => {
  const { app, clients: [first, second], clientIds, db } = await setup(t);
  const [firstInfo, secondInfo] = await matchPair(app, first, second);
  const room = db.prepare("SELECT * FROM rooms").get();
  const participants = db.prepare("SELECT * FROM participants ORDER BY id").all();

  assert.equal(typeof room.id, "number");
  assert.equal(typeof room.started_at, "number");
  assert.equal(room.ended_at, null);
  assert.equal(participants.length, 2);
  assert.deepEqual(participants.map((row) => row.nickname), [firstInfo.myNickname, secondInfo.myNickname]);
  assert.deepEqual(participants.map((row) => row.client_id_hash), clientIds.map((clientId) =>
    createHash("sha256").update(clientId).digest("hex")));
  for (const clientId of clientIds) assert.equal(JSON.stringify(participants).includes(clientId), false);
  assert.equal(db.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
});

test("유효한 메시지는 발신 참여자와 같은 sentAt으로 한 번 저장하며 SQL 입력은 데이터로 취급한다", options, async (t) => {
  const { app, clients: [first, second], db } = await setup(t);
  await matchPair(app, first, second);
  const received = once(second, "new_message");
  const text = "안녕'); DROP TABLE messages; --";
  await dispatch(app, first, "send_message", { text: `  ${text}  ` });
  const [message] = await received;
  const rows = db.prepare(`
    SELECT messages.*, participants.nickname
    FROM messages JOIN participants ON messages.participant_id = participants.id
  `).all();

  assert.equal(rows.length, 1);
  assert.equal(rows[0].text, text);
  assert.equal(rows[0].sent_at, message.sentAt);
  const room = app.state.rooms.get(app.state.users.get(first.id).roomId);
  assert.equal(rows[0].nickname, room.participants[0].nickname);
});

test("방 밖의 전송과 잘못된 메시지는 DB에도 저장하지 않는다", options, async (t) => {
  const { app, clients: [first, second], db } = await setup(t);
  await dispatch(app, first, "send_message", { text: "방 없음" });
  await matchPair(app, first, second);
  for (const data of [null, {}, { text: 7 }, { text: " \n " }, { text: "가".repeat(501) }]) {
    await dispatch(app, first, "send_message", data);
  }
  assert.equal(db.prepare("SELECT count(*) AS count FROM messages").get().count, 0);
});

test("퇴장과 연결 해제 후 기록을 보존하고 같은 브라우저는 같은 해시로 저장한다", options, async (t) => {
  const { app, clients: [first, second, third], clientIds, db } = await setup(t, 3);
  await matchPair(app, first, second);
  await dispatch(app, first, "send_message", { text: "보존할 메시지" });
  await dispatch(app, first, "leave_room");
  await dispatch(app, first, "leave_room");

  const reconnected = await connectClient(t, app.url, { auth: { clientId: clientIds[0].toUpperCase() } });
  await matchPair(app, reconnected, third);
  const disconnected = once(app.io.sockets.sockets.get(reconnected.id), "disconnect");
  reconnected.disconnect();
  await disconnected;

  const rooms = db.prepare("SELECT * FROM rooms ORDER BY id").all();
  assert.equal(rooms.length, 2);
  assert.ok(rooms.every((room) => room.ended_at >= room.started_at));
  assert.equal(db.prepare("SELECT count(*) AS count FROM messages").get().count, 1);
  const hash = createHash("sha256").update(clientIds[0]).digest("hex");
  assert.equal(db.prepare("SELECT count(*) AS count FROM participants WHERE client_id_hash = ?").get(hash).count, 2);
});

test("정상 종료 후 실제 SQLite 파일을 다시 열어도 기록이 남는다", options, async (t) => {
  const temp = makeTempDirectory();
  const databasePath = join(temp.directory, "chat.sqlite");
  const { app, clients: [first, second] } = await setup(t, 2, { databasePath });
  t.after(() => temp.cleanup());
  await matchPair(app, first, second);
  await dispatch(app, second, "send_message", { text: "파일에 보존" });
  await new Promise((resolve) => app.io.close(resolve));

  const reopened = createChatStore({ databasePath });
  try {
    assert.ok(reopened.database);
    assert.equal(reopened.database.prepare("SELECT text FROM messages").get().text, "파일에 보존");
    const room = reopened.database.prepare("SELECT * FROM rooms").get();
    assert.ok(room.ended_at >= room.started_at);
    assert.equal(reopened.database.prepare("SELECT count(*) AS count FROM participants").get().count, 2);
  } finally {
    reopened.close();
  }
});

test("DB는 다른 방의 발신자, 세 번째 참여자와 종료된 방의 메시지를 차단한다", options, async (t) => {
  const { app, clients: [first, second, third, fourth], db } = await setup(t, 4);
  await matchPair(app, first, second);
  await matchPair(app, third, fourth);
  const rooms = db.prepare("SELECT id FROM rooms ORDER BY id").all();
  const participant = db.prepare("SELECT id FROM participants WHERE room_id = ? LIMIT 1").get(rooms[0].id);
  const insert = db.prepare("INSERT INTO messages (room_id, participant_id, text, sent_at) VALUES (?, ?, ?, ?)");

  assert.throws(() => insert.run(rooms[1].id, participant.id, "다른 방", Date.now()));
  assert.throws(() => insert.run(rooms[0].id, participant.id, "가".repeat(501), Date.now()));
  assert.throws(() => db.prepare(
    "INSERT INTO participants (room_id, client_id_hash, nickname) VALUES (?, ?, ?)",
  ).run(rooms[0].id, "a".repeat(64), "세 번째 사용자"));
  await dispatch(app, first, "leave_room");
  assert.throws(() => insert.run(rooms[0].id, participant.id, "종료 후", Date.now()));
  assert.equal(db.prepare("SELECT count(*) AS count FROM messages").get().count, 0);
});

test("메시지 저장 실패에도 채팅은 계속되며 오류 로그에 본문과 ID를 남기지 않는다", options, async (t) => {
  const { app, clients: [first, second], clientIds, db, errors } = await setup(t);
  await matchPair(app, first, second);
  db.exec(`CREATE TRIGGER fail_message BEFORE INSERT ON messages
    BEGIN SELECT RAISE(ABORT, 'PRIVATE_MESSAGE'); END;`);
  const messages = recordEvents(second, "new_message");
  await dispatch(app, first, "send_message", { text: "PRIVATE_MESSAGE" });
  await flushClients(app, second);

  assert.equal(messages.length, 1);
  assert.equal(db.prepare("SELECT count(*) AS count FROM messages").get().count, 0);
  assert.match(errors.join("\n"), /save_message failed/);
  for (const value of ["PRIVATE_MESSAGE", ...clientIds]) assert.equal(errors.join("\n").includes(value), false);
  assert.equal(app.state.users.get(first.id).status, USER_STATUS.CHATTING);
});

test("참여자 저장 실패는 방 생성 트랜잭션을 롤백하고 채팅은 계속한다", options, async (t) => {
  const { app, clients: [first, second], db, errors } = await setup(t);
  db.exec(`CREATE TRIGGER fail_second_participant BEFORE INSERT ON participants
    WHEN (SELECT count(*) FROM participants WHERE room_id = NEW.room_id) = 1
    BEGIN SELECT RAISE(ABORT, 'participant failure'); END;`);
  await matchPair(app, first, second);
  const received = once(second, "new_message");
  await dispatch(app, first, "send_message", { text: "저장 실패 후 대화" });
  const [message] = await received;

  assert.equal(message.text, "저장 실패 후 대화");
  for (const table of ["rooms", "participants", "messages"]) {
    assert.equal(db.prepare(`SELECT count(*) AS count FROM ${table}`).get().count, 0);
  }
  assert.equal(app.state.rooms.size, 1);
  assert.match(errors.join("\n"), /save_room failed/);
});

test("종료 시각 저장 실패에도 방을 정리하고 상대에게 퇴장을 알린다", options, async (t) => {
  const { app, clients: [first, second], db, errors } = await setup(t);
  await matchPair(app, first, second);
  db.exec(`CREATE TRIGGER fail_end BEFORE UPDATE OF ended_at ON rooms
    BEGIN SELECT RAISE(ABORT, 'end failure'); END;`);
  const partnerLeft = once(second, "partner_left");
  await dispatch(app, first, "leave_room");
  await partnerLeft;

  assert.equal(app.state.rooms.size, 0);
  assert.equal(app.state.users.get(second.id).status, USER_STATUS.IDLE);
  assert.equal(db.prepare("SELECT ended_at FROM rooms").get().ended_at, null);
  assert.match(errors.join("\n"), /end_room failed/);
});

test("DB 파일을 열지 못해도 매칭과 메시지 전달은 동작한다", options, async (t) => {
  const temp = makeTempDirectory();
  const blocker = join(temp.directory, "not-a-directory");
  writeFileSync(blocker, "file");
  const { app, clients: [first, second], db, errors } = await setup(t, 2, {
    databasePath: join(blocker, "chat.sqlite"),
  });
  t.after(() => temp.cleanup());
  await matchPair(app, first, second);
  const received = once(second, "new_message");
  await dispatch(app, first, "send_message", { text: "DB 없이 대화" });
  const [message] = await received;

  assert.equal(db, null);
  assert.equal(message.text, "DB 없이 대화");
  assert.match(errors.join("\n"), /open failed/);
});

test("잘못된 auth.clientId는 연결 단계에서 거절한다", options, async (t) => {
  const app = await startServer(t);
  for (const clientId of [null, 7, "not-a-uuid", {}]) {
    const client = createClient(app.url, { autoConnect: false, reconnection: false, auth: { clientId } });
    t.after(() => client.disconnect());
    const rejected = once(client, "connect_error");
    client.connect();
    const [error] = await rejected;
    assert.equal(error.message, "INVALID_CLIENT_ID");
  }
  assert.equal(app.state.users.size, 0);
});
