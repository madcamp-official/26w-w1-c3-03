// 서버의 상태 이름이다. 프론트의 home / waiting / chatting / ended와 구분한다.
export const USER_STATUS = Object.freeze({
  IDLE: "idle",
  WAITING: "waiting",
  CHATTING: "chatting",
});

export function createState() {
  return {
    // socket.id -> { status, roomId }
    users: new Map(),

    // socket.id의 삽입 순서를 유지하며 중복 등록을 막는 대기열
    waitingQueue: new Set(),

    // UUID -> { id, startedAt, expiresAt, timer, timeUpdateTimer,
    //           participants: [{ socketId, nickname, clientIdHash }, ...],
    //           databaseRecord: { roomId: DB 정수 ID, participantIds: Map } | null }
    rooms: new Map(),
  };
}
