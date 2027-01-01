import rules from "./rules.json" with { type: "json" };

// 화면은 1초 동안 버튼을 막는다. 전송 지연으로 간격이 줄 수 있어 조금 짧게 잡는다.
const GUESS_COOLDOWN = 700;

// 같은 정답을 두고 동시에 추측한다. 서버가 먼저 처리한 정답이 이긴다.
//   draw()               새 정답
//   judge(text, answer)  화면에 보낼 판정
//   solved(marks)        정답인지
export function createGuess(kind, { draw, judge, solved }) {
  const { length, pattern } = rules[kind];
  const format = new RegExp(pattern);
  const valid = text => typeof text === "string" && text.length === length && format.test(text);

  return {
    start: match => ({ match, answer: draw(), guesses: [[], []], guessedAt: [-Infinity, -Infinity] }),

    act(state, player, { action, text }, now) {
      if (action !== "guess" || !valid(text) || now - state.guessedAt[player] < GUESS_COOLDOWN) return null;
      const marks = judge(text, state.answer);
      state.guessedAt[player] = now;
      state.guesses[player].push({ text, marks });
      // 오답은 버전을 올리지 않아 동시에 보낸 상대의 추측도 반영된다.
      if (!solved(marks)) return { state, bump: false };
      return { state: { ...state, phase: "over", winner: player === state.host ? 1 : 2 }, bump: true };
    },

    resign: (state, player) => ({ ...state, phase: "over", winner: player === state.host ? 2 : 1, reason: "resign" }),
    timeout: state => ({ ...state, phase: "over", winner: 0, reason: "timeout" }),

    // 정답이 같으므로 끝나기 전에는 상대의 추측 횟수만 알린다.
    view({ answer, guesses, guessedAt, ...game }, player) {
      const partner = guesses[1 - player];
      return {
        ...game,
        guesses: [...guesses[player]],
        partnerCount: partner.length,
        ...(game.phase === "over" && { answer, partnerGuesses: [...partner] }),
      };
    },
  };
}
