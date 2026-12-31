// 코드에서 기본 채팅 시간을 바꾸려면 이 값(초)만 수정한다.
export const DEFAULT_ROOM_DURATION_SECONDS = 120;
export const ROOM_DURATION_MS = DEFAULT_ROOM_DURATION_SECONDS * 1000;

// 실행 환경에 ROOM_DURATION_SECONDS를 지정하면 코드의 기본값보다 우선한다.
export function readRoomDurationMs(environment = process.env) {
  const raw = environment.ROOM_DURATION_SECONDS;
  if (raw === undefined) return ROOM_DURATION_MS;
  const milliseconds = Number(raw) * 1000;
  if (typeof raw !== "string" || !/^\d+$/.test(raw)
      || !Number.isSafeInteger(milliseconds) || milliseconds < 1 || milliseconds > 2_147_483_647) {
    throw new RangeError("ROOM_DURATION_SECONDS must be an integer between 1 and 2147483 seconds");
  }
  return milliseconds;
}
