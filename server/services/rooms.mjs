import { randomInt, randomUUID } from "node:crypto";
import { USER_STATUS } from "../state.mjs";
import { getRoomTime } from "./room-time.mjs";

const NICKNAMES = [
  "졸린 수달", "느긋한 고래", "산책하는 고양이", "웃는 여우",
  "조용한 토끼", "춤추는 펭귄", "꿈꾸는 판다", "용감한 참새",
];

export function createRoom(firstSocket, secondSocket, context) {
  const { io, state, store, roomDurationMs, roomTimeIntervalMs, now } = context;
  const firstIndex = randomInt(NICKNAMES.length);
  const secondIndex = (firstIndex + randomInt(1, NICKNAMES.length)) % NICKNAMES.length;
  const sockets = [firstSocket, secondSocket];
  const room = {
    id: randomUUID(),
    startedAt: now(),
    participants: [
      { socketId: firstSocket.id, nickname: NICKNAMES[firstIndex], clientIdHash: firstSocket.data.clientIdHash, userId: firstSocket.data.userId ?? null },
      { socketId: secondSocket.id, nickname: NICKNAMES[secondIndex], clientIdHash: secondSocket.data.clientIdHash, userId: secondSocket.data.userId ?? null },
    ],
  };
  room.expiresAt = room.startedAt + roomDurationMs;

  state.rooms.set(room.id, room);
  for (const socket of sockets) {
    const user = state.users.get(socket.id);
    user.status = USER_STATUS.CHATTING;
    user.roomId = room.id;
    socket.join(room.id);
  }

  // 방과 두 참여자는 하나의 트랜잭션으로 저장한다. 실패해도 실시간 방은 유지한다.
  room.databaseRecord = store.saveRoom(room);

  // 만료 시각은 매칭 시 고정하고 조회 요청으로 연장하지 않는다.
  const scheduleExpiry = () => {
    room.timer = setTimeout(() => {
      if (!expireRoomIfNeeded(room, context) && state.rooms.get(room.id) === room) {
        scheduleExpiry();
      }
    }, Math.max(1, Math.min(room.expiresAt - now(), 2_147_483_647)));
    room.timer.unref();
  };
  scheduleExpiry();

  // 양쪽 상태를 먼저 확정한 뒤 각자 기준의 별명을 전달한다.
  sockets.forEach((socket, index) => {
    socket.emit("matched", {
      myNickname: room.participants[index].nickname,
      partnerNickname: room.participants[1 - index].nickname,
    });
  });

  const publishTime = () => {
    if (state.rooms.get(room.id) !== room || expireRoomIfNeeded(room, context)) return;
    io.to(room.id).emit("room_time", getRoomTime(room, now()));
  };
  publishTime();
  if (state.rooms.get(room.id) === room) {
    room.timeUpdateTimer = setInterval(publishTime, roomTimeIntervalMs);
    room.timeUpdateTimer.unref();
  }
}

// 명시적인 퇴장과 연결 해제가 공유한다. 중복 호출 시 아무 작업도 하지 않는다.
export function closeRoom(socket, context) {
  const { state } = context;
  const user = state.users.get(socket.id);
  const room = state.rooms.get(user?.roomId);
  if (!room?.participants.some((member) => member.socketId === socket.id)) return;

  if (expireRoomIfNeeded(room, context)) return;
  endRoom(room, context, socket.id);
}

// 타이머가 지연되어도 요청 처리 시 절대 시각을 검사한다.
export function expireRoomIfNeeded(room, context) {
  if (context.state.rooms.get(room.id) !== room || context.now() < room.expiresAt) return false;
  endRoom(room, context);
  return true;
}

function endRoom(room, { io, state, store, now }, leavingSocketId) {
  const expired = leavingSocketId === undefined;
  clearTimeout(room.timer);
  clearInterval(room.timeUpdateTimer);
  store.endRoom(room, expired ? room.expiresAt : Math.max(room.startedAt, now()));
  state.rooms.delete(room.id);
  for (const member of room.participants) {
    const memberUser = state.users.get(member.socketId);
    if (memberUser?.roomId === room.id) {
      memberUser.status = USER_STATUS.IDLE;
      memberUser.roomId = null;
    }
    io.sockets.sockets.get(member.socketId)?.leave(room.id);
  }

  // 방 정리 후 퇴장은 상대에게, 만료는 두 사용자 모두에게 알린다.
  for (const member of room.participants) {
    if (!expired && member.socketId === leavingSocketId) continue;
    io.sockets.sockets.get(member.socketId)?.emit(expired ? "room_expired" : "partner_left");
  }
}
