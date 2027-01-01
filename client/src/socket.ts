import { io, type Socket } from "socket.io-client";
import { getClientId } from "./clientId";
import type { ClientToServerEvents, ServerToClientEvents } from "./types";

// useChat에서 매칭 대기와 유휴 연결의 재시도 간격을 따로 관리한다.
export const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
  autoConnect: false,
  reconnection: false,
  timeout: 5000,
  // 서버가 같은 브라우저의 대화를 구분할 수 있도록 연결할 때마다 전달한다.
  auth: (send) => send({ clientId: getClientId() }),
});
