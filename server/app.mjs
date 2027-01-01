import { createServer } from "node:http";
import { Server } from "socket.io";
import { createState, USER_STATUS } from "./state.mjs";
import { registerQueueHandlers } from "./handlers/queue.mjs";
import { registerChatHandlers } from "./handlers/chat.mjs";
import { handleDisconnect } from "./handlers/disconnect.mjs";
import { createChatStore, DEFAULT_DB_PATH } from "./db/store.mjs";
import { assignClientIdentity } from "./identity.mjs";
import { registerRoomTimeHandlers } from "./handlers/room-time.mjs";
import { readRoomDurationMs } from "./config.mjs";
import { createStaticHandler } from "./static.mjs";
import { createAuthService } from "./auth/service.mjs";
import { createAuthHandler } from "./auth/http.mjs";
import { registerAccountSessions } from "./auth/socket.mjs";

export { ROOM_DURATION_MS } from "./config.mjs";
export const ROOM_TIME_INTERVAL_MS = 5_000;
export const HEARTBEAT_INTERVAL_MS = 5_000;
export const HEARTBEAT_TIMEOUT_MS = 5_000;

// 생성과 실행을 분리해서 테스트마다 독립적인 서버를 만들 수 있게 한다.
export function createChatServer({
  databasePath = process.env.DB_PATH ?? DEFAULT_DB_PATH,
  logger = console,
  staticDir,
  roomDurationMs = readRoomDurationMs(),
  roomTimeIntervalMs = ROOM_TIME_INTERVAL_MS,
  pingIntervalMs = HEARTBEAT_INTERVAL_MS,
  pingTimeoutMs = HEARTBEAT_TIMEOUT_MS,
  now = Date.now,
  authOptions = {},
} = {}) {
  for (const [name, value] of Object.entries({ roomDurationMs, roomTimeIntervalMs, pingIntervalMs, pingTimeoutMs })) {
    if (!Number.isInteger(value) || value < 1 || value > 2_147_483_647) {
      throw new RangeError(`${name} must be an integer between 1 and 2147483647`);
    }
  }
  const state = createState();
  const store = createChatStore({ databasePath, logger });
  const authService = createAuthService(store.database, { now, sessionTtlMs: authOptions.sessionTtlMs });
  const allowedOrigin = authOptions.allowedOrigin ?? process.env.AUTH_ORIGIN;
  let io;
  const handleAuth = createAuthHandler(authService, {
    ...authOptions, now, logger, allowedOrigin,
    onSessionRevoked: (hash) => {
      for (const socket of io.sockets.sockets.values()) {
        if (socket.data.sessionHash === hash) socket.disconnect(true);
      }
    },
  });
  const handleStatic = createStaticHandler(staticDir);
  const httpServer = createServer((request, response) => {
    const path = request.url.split("?")[0];
    if (path === "/api/auth" || path.startsWith("/api/auth/")) void handleAuth(request, response);
    else void handleStatic(request, response);
  });

  // 화면 파일(HTTP)과 Socket.IO가 같은 포트를 사용한다. 개발 중에는 Vite 프록시를 거친다.
  io = new Server(httpServer, { pingInterval: pingIntervalMs, pingTimeout: pingTimeoutMs });
  const context = { io, state, store, roomDurationMs, roomTimeIntervalMs, now };

  io.use(assignClientIdentity);
  registerAccountSessions(io, authService, { now, allowedOrigin });
  // io.close()는 먼저 소켓 연결을 정리하고 HTTP 서버를 닫는다.
  httpServer.on("close", () => store.close());

  io.on("connection", (socket) => {
    state.users.set(socket.id, {
      status: USER_STATUS.IDLE,
      roomId: null,
    });

    registerQueueHandlers(socket, context);
    registerChatHandlers(socket, context);
    registerRoomTimeHandlers(socket, context);
    socket.on("disconnect", () => handleDisconnect(socket, context));
  });

  return { httpServer, io, state, store };
}
