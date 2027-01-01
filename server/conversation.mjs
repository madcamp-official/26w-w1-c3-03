import { randomInt } from "node:crypto";
import catalog from "./catalog.json" with { type: "json" };

export const CHAT_MS = catalog.chatSeconds * 1000;
export const names = catalog.cats.map(([name]) => name);

export function createConversation() {
  let revision = 0;
  let remaining = [];

  function drawTopic(previous) {
    if (!remaining.length) {
      remaining = catalog.topics.map((_, index) => index);
    }
    // 새 묶음의 첫 추첨에서만 직전 주제를 제외한다.
    const choices = remaining.length > 1 ? remaining.filter(i => i !== previous) : remaining;
    const next = choices[randomInt(choices.length)];
    remaining.splice(remaining.indexOf(next), 1);
    return next;
  }

  let current = drawTopic();
  return {
    topicOffset: current,
    change(request) {
      // 같은 주제에서 동시에 누른 요청은 한 번만 반영한다.
      if (request?.revision !== revision) return;
      revision++;
      current = drawTopic(current);
      return { revision, topicIndex: current };
    },
  };
}
