import { io, type Socket } from "socket.io-client";
import { getClientId } from "./clientId";
import type { ClientToServerEvents, ServerToClientEvents } from "./types";

// 연결 끊김은 퇴장으로 처리하므로 자동 재연결을 끈다.
export const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
  autoConnect: false,
  reconnection: false,
  // 서버가 같은 브라우저의 대화를 구분할 수 있도록 연결할 때마다 전달한다.
  auth: (send) => send({ clientId: getClientId() }),
});
