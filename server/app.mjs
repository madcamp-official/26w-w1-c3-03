import { errorMonitor } from "node:events";
import { createHealth } from "./health.mjs";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { createState, USER_STATUS } from "./state.mjs";
import { registerQueueHandlers } from "./handlers/queue.mjs";
import { registerChatHandlers } from "./handlers/chat.mjs";
import { handleDisconnect } from "./handlers/disconnect.mjs";
import { createChatStore, DEFAULT_DB_PATH } from "./db/store.mjs";
import { assignClientIdentity } from "./identity.mjs";
import { createStaticHandler } from "./static.mjs";
import { withAuth } from "./auth.mjs";

// 생성과 실행을 분리해서 테스트마다 독립적인 서버를 만들 수 있게 한다.
export async function createChatServer({ databasePath = process.env.DB_PATH ?? DEFAULT_DB_PATH,
  driver = process.env.DB_DRIVER ?? "sqlite", storageOptions = {}, logger = console, staticDir } = {}) {
  const state = createState();
  const health = createHealth();
  const options = { ...storageOptions, logger, onFailure: health.record };
  let store;
  if (driver === "dynamodb-split") {
    store = await (await import("./db/dynamodb/split-store.mjs")).createSplitStore(options);
  } else if (driver === "dynamodb") {
    store = await (await import("./db/dynamodb/store.mjs")).createDynamoStore(options);
  } else if (driver === "sqlite") {
    store = createChatStore({ databasePath, logger, onFailure: health.record });
  } else throw new Error("DB_DRIVER must be sqlite, dynamodb or dynamodb-split");
  function activity() {
    const sockets = io.sockets.sockets;
    const games = {};
    for (const room of state.rooms.values()) {
      const game = room.game.view(0);
      if (game.phase === "play") games[game.kind] = (games[game.kind] ?? 0) + 1;
    }
    const first = state.waitingQueue.values().next().value;
    return {
      online: new Set(Array.from(sockets.values(), socket => socket.data.clientIdHash)).size,
      waiting: state.waitingQueue.size,
      rooms: state.rooms.size,
      games, draining: state.draining,
      queuedAt: sockets.get(first)?.data.queuedAt ?? null,
      oldestRoom: state.rooms.values().next().value?.startedAt ?? null,
    };
  }
  // 세션이 종료된 계정의 매칭 대기를 바로 끝낸다. 진행 중인 익명 채팅은 유지한다.
  function cancelWaiting(username, sessionId) {
    context.sessionRevision++;
    for (const socket of io.sockets.sockets.values()) {
      if (sessionId ? socket.data.outfitSession === sessionId : socket.data.account === username) {
        socket.data.outfit = undefined;
        socket.data.outfitSession = undefined;
      }
    }
    if (sessionId) return;
    for (const id of [...state.waitingQueue]) {
      const socket = io.sockets.sockets.get(id);
      if (socket?.data.account === username) socket.disconnect();
    }
  }
  const httpServer = createServer(withAuth(store.database, createStaticHandler(staticDir), activity, health, cancelWaiting,
    post => io.emit("board_post", post)));
  httpServer.on(errorMonitor, error => health.record("server", "http", error));

  // 화면 파일(HTTP)과 Socket.IO가 같은 포트를 사용한다. 개발 중에는 Vite 프록시를 거친다.
  const io = new Server(httpServer);
  const context = { io, state, store, sessionRevision: 0 };

  io.use(assignClientIdentity);
  // io.close()는 먼저 소켓 연결을 정리하고 HTTP 서버를 닫는다.
  let storageClosed;
  const closeStorage = () => storageClosed ??= store.driver === "dynamodb"
    ? (async () => { await store.drain(); await health.flush(); await store.close(); })()
    : Promise.resolve(store.close());
  httpServer.on("close", () => { void closeStorage(); });

  io.on("connection", (socket) => {
    state.users.set(socket.id, {
      status: USER_STATUS.IDLE,
      roomId: null,
    });

    registerQueueHandlers(socket, context);
    registerChatHandlers(socket, context);
    socket.on("disconnect", () => handleDisconnect(socket, context));
  });

  return { httpServer, io, state, store, async close() {
    await new Promise(resolve => io.close(resolve));
    await closeStorage();
  } };
}
