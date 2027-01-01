import { randomInt } from "node:crypto";
import catalog from "./catalog.json" with { type: "json" };

export const CHAT_MS = catalog.chatSeconds * 1000;
export const names = catalog.cats.map(([name]) => name);

export function createConversation() {
  let revision = 0;
  return {
    topicOffset: randomInt(catalog.topics.length),
    change(request) {
      // 같은 주제에서 동시에 누른 요청은 한 번만 반영한다.
      if (request?.revision !== revision) return;
      revision++;
      return { revision };
    },
  };
}
