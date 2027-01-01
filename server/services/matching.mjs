import { USER_STATUS } from "../state.mjs";
import { createRoom } from "./rooms.mjs";

export function matchWaitingUsers(context) {
  const { io, state } = context;
  if (state.draining) return;

  // 연결이 끊겼거나 이미 대기를 취소한 항목은 매칭 대상에서 제외한다.
  for (const socketId of state.waitingQueue) {
    const user = state.users.get(socketId);
    const socket = io.sockets.sockets.get(socketId);
    if (!socket?.connected || user?.status !== USER_STATUS.WAITING
        || user.roomId !== null) {
      state.waitingQueue.delete(socketId);
    }
  }

  // 기본 메모리 어댑터에서 상태 변경과 방 생성은 await 없이 처리한다.
  while (state.waitingQueue.size >= 2) {
    const [firstId] = state.waitingQueue;
    const identity = io.sockets.sockets.get(firstId).data.clientIdHash;
    const secondId = Array.from(state.waitingQueue).find(id =>
      io.sockets.sockets.get(id).data.clientIdHash !== identity);
    if (!secondId) break;
    state.waitingQueue.delete(firstId);
    state.waitingQueue.delete(secondId);

    createRoom(
      io.sockets.sockets.get(firstId),
      io.sockets.sockets.get(secondId),
      context,
    );
  }
}
