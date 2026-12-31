import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { startServer, connectClient, dispatch } from "./helpers.mjs";
import { USER_STATUS } from "../state.mjs";

const options = { timeout: 10000 };

function waitForPacket(socket, predicate) {
  return new Promise((resolve) => {
    const listener = ({ data }) => {
      const packet = String(data);
      if (!predicate(packet)) return;
      socket.removeEventListener("message", listener);
      resolve(packet);
    };
    socket.addEventListener("message", listener);
  });
}

test("접속 핸드셰이크에서 5초 ping 간격과 5초 응답 제한을 전달한다", options, async (t) => {
  const app = await startServer(t);
  const response = await fetch(`${app.url}/socket.io/?EIO=4&transport=polling`, {
    headers: { Connection: "close" },
  });
  const packet = await response.text();
  assert.equal(packet[0], "0");
  const handshake = JSON.parse(packet.slice(1));
  assert.equal(handshake.pingInterval, 5000);
  assert.equal(handshake.pingTimeout, 5000);
});

test("pong 응답 중에는 연결을 유지하고 응답이 끊기면 방과 DB 종료를 처리한다", options, async (t) => {
  const app = await startServer(t, { pingIntervalMs: 100, pingTimeoutMs: 200 });
  const partner = await connectClient(t, app.url);
  const raw = new WebSocket(`${app.url.replace("http:", "ws:")}/socket.io/?EIO=4&transport=websocket`);
  t.after(() => raw.close());
  let respondToPing = true;
  raw.addEventListener("message", ({ data }) => {
    if (data === "2" && respondToPing) raw.send("3");
  });
  await waitForPacket(raw, (packet) => packet.startsWith("0"));
  const namespaceConnected = waitForPacket(raw, (packet) => packet.startsWith("40"));
  raw.send("40");
  const rawId = JSON.parse((await namespaceConnected).slice(2)).sid;
  const serverSocket = app.io.sockets.sockets.get(rawId);
  const rawMatched = waitForPacket(raw, (packet) =>
    packet.startsWith("42") && JSON.parse(packet.slice(2))[0] === "matched");
  const partnerMatched = once(partner, "matched");
  await dispatch(app, partner, "join_queue");
  raw.send('42["join_queue"]');
  await Promise.all([rawMatched, partnerMatched]);

  // 실제 Engine.IO ping에 응답해 여러 번의 연결 확인을 통과한다.
  await waitForPacket(raw, (packet) => packet === "2");
  await waitForPacket(raw, (packet) => packet === "2");
  assert.equal(app.state.users.get(rawId).status, USER_STATUS.CHATTING);

  const disconnected = once(serverSocket, "disconnect");
  const partnerLeft = once(partner, "partner_left");
  respondToPing = false;
  const [[reason]] = await Promise.all([disconnected, partnerLeft]);
  assert.equal(reason, "ping timeout");
  assert.equal(app.state.users.has(rawId), false);
  assert.equal(app.state.rooms.size, 0);
  assert.equal(app.state.users.get(partner.id).status, USER_STATUS.IDLE);
  const room = app.store.database.prepare("SELECT started_at, ended_at FROM rooms").get();
  assert.ok(room.ended_at >= room.started_at);
});
