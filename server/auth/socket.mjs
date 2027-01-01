import { readSessionToken, validateOrigin } from "./cookies.mjs";
import { hashSessionToken } from "./service.mjs";

export function registerAccountSessions(io, service, { now = Date.now, allowedOrigin } = {}) {
  io.use((socket, next) => {
    const token = readSessionToken(socket.request);
    if (!token) return next();
    try {
      validateOrigin(socket.request, allowedOrigin);
      const session = service.getSession(token);
      if (!session) return next(new Error("UNAUTHORIZED"));
      socket.data.userId = session.user.userId;
      socket.data.sessionHash = hashSessionToken(token);
      socket.data.sessionExpiresAt = session.expiresAt;
      next();
    } catch {
      next(new Error("UNAUTHORIZED"));
    }
  });

  io.on("connection", (socket) => {
    if (!socket.data.sessionHash) return;
    let timer;
    const scheduleExpiry = () => {
      timer = setTimeout(() => {
        if (now() >= socket.data.sessionExpiresAt) socket.disconnect(true);
        else scheduleExpiry();
      }, Math.max(1, Math.min(socket.data.sessionExpiresAt - now(), 2_147_483_647)));
      timer.unref();
    };
    scheduleExpiry();
    socket.once("disconnect", () => clearTimeout(timer));
    socket.use((packet, next) => {
      try {
        if (!service.getSession(readSessionToken(socket.request))) {
          socket.disconnect(true);
          return;
        }
        next();
      } catch {
        socket.disconnect(true);
      }
    });
  });
}
