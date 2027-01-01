import { randomInt, randomUUID } from "node:crypto";
import { USER_STATUS } from "../state.mjs";

import { createConversation, names as NICKNAMES } from "../conversation.mjs";
import { createGame } from "../game.mjs";

export function createRoom(firstSocket, secondSocket, { state, store }) {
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

// 채팅 중인 연결이 속한 방. 없으면 undefined를 돌려준다.
export function findRoom(socket, { state }) {
  const user = state.users.get(socket.id);
  if (user?.status !== USER_STATUS.CHATTING) return;
  const room = state.rooms.get(user.roomId);
  if (room?.participants.some(member => member.socketId === socket.id)) return room;
}

// 명시적인 퇴장과 연결 해제가 공유한다. 중복 호출 시 아무 작업도 하지 않는다.
export function closeRoom(socket, { io, state, store }) {
  const user = state.users.get(socket.id);
  const room = state.rooms.get(user?.roomId);
  if (!room?.participants.some((member) => member.socketId === socket.id)) return;

  store.endRoom(room, Math.max(room.startedAt, Date.now()));
  state.rooms.delete(room.id);
  for (const member of room.participants) {
    const memberUser = state.users.get(member.socketId);
    if (memberUser?.roomId === room.id) {
      memberUser.status = USER_STATUS.IDLE;
      memberUser.roomId = null;
    }
    io.sockets.sockets.get(member.socketId)?.leave(room.id);
  }

  // 방과 상태를 정리한 뒤 남은 사용자에게만 알린다.
  for (const member of room.participants) {
    if (member.socketId === socket.id) continue;
    io.sockets.sockets.get(member.socketId)?.emit("partner_left");
  }
}
