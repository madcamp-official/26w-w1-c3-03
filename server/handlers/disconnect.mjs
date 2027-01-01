import { closeRoom } from "../services/rooms.mjs";

export function handleDisconnect(socket, context) {
  const { state } = context;

  // 사용자 정보가 남아 있을 때 방을 닫고 상대에게 알린다.
  socket.data.again?.clear("closed");
  closeRoom(socket, context);

  state.waitingQueue.delete(socket.id);
  state.users.delete(socket.id);
}
