import { CHAT_MS } from "./conversation.mjs";

// 초대와 결과 확인 시간은 차감하고, 실제 대국 시간만 제외한다.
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
      timer = setTimeout(onExpire, frozen);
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
