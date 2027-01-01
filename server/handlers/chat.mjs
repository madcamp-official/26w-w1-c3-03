import { USER_STATUS } from "../state.mjs";
import { closeRoom } from "../services/rooms.mjs";

const MAX_MESSAGE_LENGTH = 500;

export function registerChatHandlers(socket, context) {
  const { io, state, store } = context;

  function currentRoom(now = Date.now()) {
    const user = state.users.get(socket.id);
    if (user?.status !== USER_STATUS.CHATTING) return;
    const room = state.rooms.get(user.roomId);
    if (!room?.participants.some(member => member.socketId === socket.id)) return;
    if (now >= room.expiresAt) return closeRoom(socket, context);
    return room;
  }

  socket.on("game_action", request => {
    const now = Date.now();
    const room = currentRoom(now);
    if (!room) return;
    const player = room.participants.findIndex(member => member.socketId === socket.id);
    if (!room.game.update(player, request)) return;
    const remainingMs = room.clock.sync(room.game.view(player).phase === "play", now);
    room.participants.forEach(({ socketId }, index) => {
      io.to(socketId).emit("game_state", room.game.view(index), remainingMs);
    });
  });

  socket.on("change_topic", request => {
    const room = currentRoom();
    const topic = room?.conversation.change(request);
    if (topic) io.to(room.id).emit("topic_changed", topic);
  });

  socket.on("typing", active => {
    const room = currentRoom();
    if (room && typeof active === "boolean") socket.to(room.id).emit("typing", active);
  });

  socket.on("send_message", (data) => {
    if (typeof data?.text !== "string") return;
    const text = data.text.trim();
    if (!text || text.length > MAX_MESSAGE_LENGTH) return;

    const room = currentRoom();
    if (!room) return;

    const partner = room.participants.find((member) => member.socketId !== socket.id);
    const partnerUser = state.users.get(partner.socketId);
    const partnerSocket = io.sockets.sockets.get(partner.socketId);
    if (!partnerSocket?.connected || partnerUser?.status !== USER_STATUS.CHATTING
        || partnerUser.roomId !== room.id) return;

    const sentAt = Date.now();
    // README 정책: 저장을 시도하되, 실패해도 유효한 메시지는 전달한다.
    room.conversation.message(socket.id, text);
    store.saveMessage(room, socket.id, text, sentAt);
    socket.emit("new_message", { sender: "me", text, sentAt });
    partnerSocket.emit("new_message", { sender: "partner", text, sentAt });
  });

  socket.on("leave_room", () => {
    closeRoom(socket, context);
  });
}
