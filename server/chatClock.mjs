import { CHAT_MS } from "./conversation.mjs";

// 게임 세션이 초대 유예와 게임 진행 중에만 시계를 정지한다.
export function createChatClock(startedAt, onExpire) {
  let deadline = startedAt + CHAT_MS;
  let frozen = null;
  let timer = setTimeout(onExpire, CHAT_MS);

  function sync(playing, now) {
    if (playing && frozen === null) {
      frozen = Math.max(0, deadline - now);
      clearTimeout(timer);
    } else if (!playing && frozen !== null) {
      deadline = now + frozen;
      // 초대 유예 만료 콜백이 늦어져도 실제 마감 시각에 맞춘다.
      timer = setTimeout(onExpire, Math.max(0, deadline - Date.now()));
      frozen = null;
    }
    return frozen ?? Math.max(0, deadline - now);
  }

  return {
    sync,
    get expiresAt() { return frozen === null ? deadline : Infinity; },
    stop() { clearTimeout(timer); },
  };
}
