import rules from "./rules.json" with { type: "json" };

const items = Object.keys(rules.profile);
const formats = new Map(items.map(item => [item, new RegExp(rules.profile[item])]));
const valid = (item, text) => typeof text === "string" && formats.get(item).test(text);

// 각자 자기 정답을 먼저 입력하고, 항목마다 초대한 사람부터 한 번씩 상대의 정답을 맞힌다.
// 입력한 정답(answers)은 퀴즈가 끝날 때까지만 두고 어떤 화면에도 보내지 않는다.
export function createProfile() {
  const seat = (state, player) => player === state.host ? 1 : 2;
  const turn = ({ results }) => results.length % 2 + 1;
  const item = ({ results }) => items[Math.floor(results.length / 2)];

  function finish({ answers, ...state }, winner, reason) {
    return { ...state, phase: "over", winner, ...(reason && { reason }) };
  }

  function answer(state, text, correct) {
    const results = [...state.results, { player: turn(state), item: item(state), text, correct }];
    const next = { ...state, results };
    if (results.length < items.length * 2) return next;
    const [host, guest] = [1, 2].map(player => results.filter(result => result.correct && result.player === player).length);
    return finish(next, host === guest ? 0 : host > guest ? 1 : 2);
  }

  // 입력 단계에서 그만두면 초대를 거절한 것과 같다. 입력한 정답이 남지 않게 상태를 새로 만든다.
  const canceled = () => ({ phase: "idle", reason: "decline" });

  return {
    start: match => ({ match, stage: "setup", answers: [null, null], results: [] }),

    act(state, player, request) {
      if (state.stage === "setup") {
        const { action, answers } = request;
        if (action !== "answers" || state.answers[player] || !answers || !items.every(item => valid(item, answers[item]))) return null;
        const next = [...state.answers];
        next[player] = Object.fromEntries(items.map(item => [item, answers[item]]));
        // 첫 입력은 버전을 올리지 않아 동시에 보낸 상대의 입력도 반영된다.
        const ready = next.every(Boolean);
        return { state: { ...state, answers: next, stage: ready ? "quiz" : "setup" }, bump: ready };
      }
      if (request.action !== "guess" || seat(state, player) !== turn(state) || !valid(item(state), request.text)) return null;
      return { state: answer(state, request.text, request.text === state.answers[1 - player][item(state)]), bump: true };
    },

    resign: (state, player) => state.stage === "setup" ? canceled() : finish(state, 3 - seat(state, player), "resign"),
    timeout: state => state.stage === "setup" ? canceled() : answer(state, null, false),

    view(state, player) {
      const { phase, kind, host, revision, match, stage, answers, results, winner, reason } = state;
      return {
        phase, kind, host, revision, match, stage, results,
        ...(stage === "setup" && { ready: !!answers[player], partnerReady: !!answers[1 - player] }),
        ...(phase === "play" && stage === "quiz" && { turn: turn(state), item: item(state) }),
        ...(phase === "over" && { winner, reason }),
      };
    },
  };
}
