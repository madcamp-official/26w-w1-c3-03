import { randomInt, randomUUID } from "node:crypto";
import { USER_STATUS } from "../state.mjs";

import { CHAT_MS, createConversation, names as NICKNAMES } from "../conversation.mjs";
import { createGame } from "../game.mjs";

export function createRoom(firstSocket, secondSocket, context) {
  const { state, store } = context;
  // 대기 중이던 고양이를 유지하고 같은 조합일 때만 한쪽을 바꾼다.
  const valid = index => Number.isInteger(index) && index >= 0 && index < NICKNAMES.length;
  const a = firstSocket.data.cat;
  const b = secondSocket.data.cat;
  const firstIndex = valid(a) ? a : randomInt(NICKNAMES.length);
  const secondIndex = valid(b) && b !== firstIndex ? b
    : (firstIndex + randomInt(1, NICKNAMES.length)) % NICKNAMES.length;
  const sockets = [firstSocket, secondSocket];
  const room = {
    id: randomUUID(),
    startedAt: Date.now(),
    conversation: createConversation(),
    game: createGame([firstSocket.id, secondSocket.id]),
    participants: [
      { socketId: firstSocket.id, nickname: NICKNAMES[firstIndex], clientIdHash: firstSocket.data.clientIdHash },
      { socketId: secondSocket.id, nickname: NICKNAMES[secondIndex], clientIdHash: secondSocket.data.clientIdHash },
    ],
  };

  room.expiresAt = room.startedAt + CHAT_MS;
  room.pausedAt = null; // 게임이 열려 대화 시간이 멈춘 시각
  room.timer = setTimeout(() => finishRoom(room, context), CHAT_MS);
  state.rooms.set(room.id, room);
  for (const socket of sockets) {
    const user = state.users.get(socket.id);
    user.status = USER_STATUS.CHATTING;
    user.roomId = room.id;
    socket.join(room.id);
  }

  // 방과 두 참여자는 하나의 트랜잭션으로 저장한다. 실패해도 실시간 방은 유지한다.
  room.databaseRecord = store.saveRoom(room);

  // 양쪽 상태를 먼저 확정한 뒤 각자 기준의 별명을 전달한다.
  sockets.forEach((socket, index) => {
    socket.emit("matched", {
      startedAt: room.startedAt,
      myNickname: room.participants[index].nickname,
      partnerNickname: room.participants[1 - index].nickname,
    });
  });
}

const isExpired = (room) => room.pausedAt === null && Date.now() >= room.expiresAt;

// 게임이 열려 있는 동안 대화 시간을 멈추고, 닫히면 멈춘 만큼 종료 시각을 미룬다.
export function syncRoomTimer(room, context) {
  const now = Date.now();
  if (room.game.isOpen() && room.pausedAt === null) {
    clearTimeout(room.timer);
    room.pausedAt = now;
  } else if (!room.game.isOpen() && room.pausedAt !== null) {
    room.expiresAt += now - room.pausedAt;
    room.pausedAt = null;
    room.timer = setTimeout(() => finishRoom(room, context), room.expiresAt - now);
  }
}

// 채팅 중인 연결이 속한 방. 없거나 시간이 끝났으면 undefined를 돌려준다.
export function findRoom(socket, context) {
  const { state } = context;
  const user = state.users.get(socket.id);
  if (user?.status !== USER_STATUS.CHATTING) return;
  const room = state.rooms.get(user.roomId);
  if (!room?.participants.some(member => member.socketId === socket.id)) return;
  if (isExpired(room)) return closeRoom(socket, context);
  return room;
}

// 명시적인 퇴장과 연결 해제가 공유한다. 중복 호출 시 아무 작업도 하지 않는다.
export function closeRoom(socket, context) {
  const { state } = context;
  const user = state.users.get(socket.id);
  const room = state.rooms.get(user?.roomId);
  if (!room?.participants.some((member) => member.socketId === socket.id)) return;

  finishRoom(room, context, socket.id);
}

function finishRoom(room, { io, state, store }, leavingId) {
  if (!state.rooms.has(room.id)) return;
  clearTimeout(room.timer);
  const now = Date.now();
  const expired = !leavingId || isExpired(room);
  store.endRoom(room, expired ? room.expiresAt : Math.max(room.startedAt, now));
  state.rooms.delete(room.id);
  for (const member of room.participants) {
    const memberUser = state.users.get(member.socketId);
    if (memberUser?.roomId === room.id) {
      memberUser.status = USER_STATUS.IDLE;
      memberUser.roomId = null;
    }
    io.sockets.sockets.get(member.socketId)?.leave(room.id);
  }

  // 시간 만료 시에는 두 참여자에게 같은 종료 시각을 알린다.
  for (const member of room.participants) {
    const client = io.sockets.sockets.get(member.socketId);
    if (expired) client?.emit("room_expired", room.expiresAt);
    else if (member.socketId !== leavingId) client?.emit("partner_left");
  }
}
