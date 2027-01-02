import { activeOutfitSession, publicOutfit } from "../outfit.mjs";
import { publicTitle } from "../achievements.mjs";
import { USER_STATUS } from "../state.mjs";
import { closeRoom } from "../services/rooms.mjs";
import catalog from "../catalog.json" with { type: "json" };
import { randomUUID } from "node:crypto";

const MAX_MESSAGE_LENGTH = 500;
// 클라이언트는 1초 동안 버튼을 막는다. 전송 지연으로 간격이 줄 수 있어 조금 짧게 잡는다.
const REACTION_COOLDOWN = 700;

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

  socket.on("set_outfit", items => {
    const room = currentRoom();
    if (!room || !Array.isArray(items) || !activeOutfitSession(socket.data, store)) return;
    const outfit = publicOutfit(items);
    if (items.length && !outfit) return;
    socket.data.outfit = outfit;
    socket.to(room.id).emit("partner_outfit", outfit ?? []);
  });

  socket.on("set_title", id => {
    const title = publicTitle(id);
    if ((id !== null && !title) || title === socket.data.title) return;
    if (state.users.get(socket.id)?.status === USER_STATUS.WAITING) {
      socket.data.title = title;
      return;
    }
    const room = currentRoom();
    if (!room) return;
    socket.data.title = title;
    socket.to(room.id).emit("partner_title", title ?? null);
  });

  socket.on("game_action", request => {
    const now = Date.now();
    const room = currentRoom(now);
    if (!room) return;
    const player = room.participants.findIndex(member => member.socketId === socket.id);
    room.game.update(player, request);
  });

  // 게임 중 짧은 반응. 정해진 목록의 번호만 받고 대화로 저장하지 않는다.
  let lastReaction = -Infinity;
  socket.on("reaction", index => {
    if (!Number.isInteger(index) || index < 0 || index >= catalog.reactions.length) return;
    const now = Date.now();
    const room = currentRoom(now);
    if (!room || !["play", "over"].includes(room.game.view(0).phase)) return;
    if (now - lastReaction < REACTION_COOLDOWN) return;
    lastReaction = now;
    socket.emit("reaction", { sender: "me", index });
    socket.to(room.id).emit("reaction", { sender: "partner", index });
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
    if (store.driver === "dynamodb") {
      const record = {id:randomUUID(),seq:room.messageSequence=(room.messageSequence??0)+1};
      room.persistence = store.track(room.persistence.then(async () => {
        if (!socket.connected || currentRoom() !== room || !partnerSocket.connected || state.users.get(partner.socketId)?.roomId !== room.id) return;
        await store.saveMessage(room,socket.id,text,sentAt,record);
        if (!socket.connected || currentRoom() !== room || !partnerSocket.connected || state.users.get(partner.socketId)?.roomId !== room.id) return;
        socket.emit("new_message",{sender:"me",text,sentAt});
        partnerSocket.emit("new_message",{sender:"partner",text,sentAt});
      }));
      return;
    }
    // README 정책: 저장을 시도하되, 실패해도 유효한 메시지는 전달한다.
    store.saveMessage(room, socket.id, text, sentAt);
    socket.emit("new_message", { sender: "me", text, sentAt });
    partnerSocket.emit("new_message", { sender: "partner", text, sentAt });
  });

  socket.on("chat_again", request => {
    const offer = socket.data.again;
    if (offer && offer.id === request?.id && typeof request.accept === "boolean") {
      offer.reply(socket, request.accept);
    }
  });

  socket.on("leave_room", () => {
    closeRoom(socket, context);
  });
}
