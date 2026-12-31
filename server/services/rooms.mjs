import { randomInt, randomUUID } from "node:crypto";
import { USER_STATUS } from "../state.mjs";

const NICKNAMES = [
  "졸린 수달", "느긋한 고래", "산책하는 고양이", "웃는 여우",
  "조용한 토끼", "춤추는 펭귄", "꿈꾸는 판다", "용감한 참새",
];

export function createRoom(firstSocket, secondSocket, { state, store }) {
  const firstIndex = randomInt(NICKNAMES.length);
  const secondIndex = (firstIndex + randomInt(1, NICKNAMES.length)) % NICKNAMES.length;
  const sockets = [firstSocket, secondSocket];
  const room = {
    id: randomUUID(),
    startedAt: Date.now(),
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
      myNickname: room.participants[index].nickname,
      partnerNickname: room.participants[1 - index].nickname,
    });
  });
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
