import { USER_STATUS } from "../state.mjs";
import { closeRoom } from "../services/rooms.mjs";

const MAX_MESSAGE_LENGTH = 500;

export function registerChatHandlers(socket, context) {
  const { io, state, store } = context;

  socket.on("send_message", (data) => {
    if (typeof data?.text !== "string") return;
    const text = data.text.trim();
    if (!text || text.length > MAX_MESSAGE_LENGTH) return;

    const user = state.users.get(socket.id);
    if (user?.status !== USER_STATUS.CHATTING) return;

    // roomId나 sender를 입력받지 않고 현재 연결의 실제 방에서 상대를 찾는다.
    const room = state.rooms.get(user.roomId);
    if (!room?.participants.some((member) => member.socketId === socket.id)) return;

    const partner = room.participants.find((member) => member.socketId !== socket.id);
    const partnerUser = state.users.get(partner.socketId);
    const partnerSocket = io.sockets.sockets.get(partner.socketId);
    if (!partnerSocket?.connected || partnerUser?.status !== USER_STATUS.CHATTING
        || partnerUser.roomId !== room.id) return;

    const sentAt = Date.now();
    // README 정책: 저장을 시도하되, 실패해도 유효한 메시지는 전달한다.
    store.saveMessage(room, socket.id, text, sentAt);
    socket.emit("new_message", { sender: "me", text, sentAt });
    partnerSocket.emit("new_message", { sender: "partner", text, sentAt });
  });

  socket.on("leave_room", () => {
    closeRoom(socket, context);
  });
}
