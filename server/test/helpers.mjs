import { once } from "node:events";
import { io as createClient } from "socket.io-client";
import { createChatServer, ROOM_DURATION_MS } from "../app.mjs";

export async function startServer(t, options = {}) {
  const app = createChatServer({ databasePath: ":memory:", roomDurationMs: ROOM_DURATION_MS, ...options });
  t.after(() => new Promise((resolve) => app.io.close(resolve)));
  app.httpServer.listen(0, "127.0.0.1");
  await once(app.httpServer, "listening");
  return { ...app, url: `http://127.0.0.1:${app.httpServer.address().port}` };
}

export async function connectClient(t, url, options = {}) {
  const client = createClient(url, {
    autoConnect: false,
    reconnection: false,
    timeout: 2000,
    ...options,
  });
  t.after(() => client.disconnect());
  const connected = new Promise((resolve, reject) => {
    client.once("connect", resolve);
    client.once("connect_error", reject);
  });
  client.connect();
  await connected;
  return client;
}

export async function dispatch(app, client, event, ...args) {
  // 업무 핸들러 다음에 등록한 리스너로, 서버가 요청을 처리했는지 확인한다.
  const handled = once(app.io.sockets.sockets.get(client.id), event);
  client.emit(event, ...args);
  await handled;
}

export async function flushClients(app, ...clients) {
  // 앞서 전송된 패킷의 수신을 확인한다. 테스트 서버에서만 보내는 표식이다.
  // 임의의 sleep 없이 잘못된 이벤트가 전달되지 않았는지도 검사할 수 있다.
  await Promise.all(clients.map(async (client) => {
    const received = once(client, "__test_flush");
    app.io.sockets.sockets.get(client.id).emit("__test_flush");
    await received;
  }));
}

export async function matchPair(app, first, second) {
  const firstMatched = once(first, "matched");
  const secondMatched = once(second, "matched");
  await dispatch(app, first, "join_queue");
  await dispatch(app, second, "join_queue");
  const [[firstInfo], [secondInfo]] = await Promise.all([firstMatched, secondMatched]);
  return [firstInfo, secondInfo];
}

export function recordEvents(client, event) {
  const events = [];
  client.on(event, (payload) => events.push(payload));
  return events;
}
