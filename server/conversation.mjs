import catalog from "./catalog.json" with { type: "json" };

export const CHAT_MS = catalog.chatSeconds * 1000;
export const names = catalog.cats.map(([name]) => name);

export function createConversation() {
  let topic = { revision: 0, round: 0, choice: 0, start: 0 };
  let count = 0;
  const authors = new Set();
  return {
    message(sender, text) {
      count++;
      if (!catalog.greetings.includes(text)) authors.add(sender);
    },
    change(request) {
      const { round, choice, revision } = topic;
      const options = catalog.topics[round];
      // 동시에 누른 교체 요청은 한 번만 반영한다.
      if (!options || request?.revision !== revision) return;
      if (authors.size === 1) return;
      const next = authors.size === 2;
      if (request.action !== (next ? "next" : "swap")) return;
      topic = {
        revision: revision + 1,
        round: next ? round + 1 : round,
        choice: next ? 0 : (choice + 1) % options.length,
        start: count,
      };
      authors.clear();
      return topic;
    },
  };
}
