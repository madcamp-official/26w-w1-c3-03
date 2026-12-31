// 조회 응답과 주기적인 전송이 같은 시간 계산을 사용한다.
export function getRoomTime(room, serverNow) {
  return {
    startedAt: room.startedAt,
    expiresAt: room.expiresAt,
    serverNow,
    remainingMs: Math.max(0, room.expiresAt - serverNow),
  };
}
