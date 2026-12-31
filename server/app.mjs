import { createServer } from "node:http";
import { Server } from "socket.io";
import { createState, USER_STATUS } from "./state.mjs";
import { registerQueueHandlers } from "./handlers/queue.mjs";
import { registerChatHandlers } from "./handlers/chat.mjs";
import { handleDisconnect } from "./handlers/disconnect.mjs";
import { createChatStore, DEFAULT_DB_PATH } from "./db/store.mjs";
import { assignClientIdentity } from "./identity.mjs";

// 생성과 실행을 분리해서 테스트마다 독립적인 서버를 만들 수 있게 한다.
export function createChatServer({ databasePath = process.env.DB_PATH ?? DEFAULT_DB_PATH, logger = console } = {}) {
  const state = createState();
  const store = createChatStore({ databasePath, logger });
  const httpServer = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Campfire server");
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  });

  // 기존 Vite 프록시를 통해 HTTP와 Socket.IO가 같은 포트를 사용한다.
  const io = new Server(httpServer);
  const context = { io, state, store };

  io.use(assignClientIdentity);
  // io.close()는 먼저 소켓 연결을 정리하고 HTTP 서버를 닫는다.
  httpServer.on("close", () => store.close());

  io.on("connection", (socket) => {
    state.users.set(socket.id, {
      status: USER_STATUS.IDLE,
      roomId: null,
    });

    registerQueueHandlers(socket, context);
    registerChatHandlers(socket, context);
    socket.on("disconnect", () => handleDisconnect(socket, context));
  });

  return { httpServer, io, state, store };
}
