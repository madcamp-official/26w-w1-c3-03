import { randomInt } from "node:crypto";
import { categories, emptyScores, roll, totals } from "./yachtRules.mjs";

// 초대한 사람부터 번갈아 굴리고 기록한다. 12개를 모두 채웠을 때 합계가 높은 사람이 이긴다.
export function createYacht(one = () => randomInt(1, 7)) {
  const seat = (state, player) => player === state.host ? 1 : 2;
  const filled = scores => scores.filter(score => score !== null).length;
  const turn = ({ scores }) => filled(scores[0]) > filled(scores[1]) ? 2 : 1;
  const finish = (state, winner, reason) => ({ ...state, phase: "over", winner, ...(reason && { reason }) });
  const fresh = { dice: [], kept: [], rolls: 0 };

  return {
    start: match => ({ match, ...fresh, scores: [emptyScores(), emptyScores()] }),

    act(state, player, request) {
      const mine = seat(state, player);
      if (mine !== turn(state)) return null;
      if (request.action === "roll") {
        const dice = roll(state.dice, state.rolls, request.keep, one);
        if (!dice) return null;
        return { state: { ...state, dice, kept: state.rolls ? [...request.keep] : dice.map(() => false), rolls: state.rolls + 1 }, bump: true };
      }
      if (request.action !== "score" || !state.rolls) return null;
      const { category } = request;
      const own = state.scores[mine - 1];
      if (!Number.isInteger(category) || own[category] !== null) return null;
      const points = categories[category].points(state.dice);
      const scores = state.scores.map(list => list === own ? own.map((score, i) => i === category ? points : score) : list);
      const next = { ...state, ...fresh, scores, last: { player: mine, category, points, dice: state.dice } };
      if (scores.some(list => list.includes(null))) return { state: next, bump: true };
      const [host, guest] = scores.map(list => totals(list).total);
      return { state: finish(next, host === guest ? 0 : host > guest ? 1 : 2), bump: true };
    },

    resign: (state, player) => finish(state, 3 - seat(state, player), "resign"),
    timeout: state => finish(state, 3 - turn(state), "timeout"),
    view: state => state.phase === "play" ? { ...state, turn: turn(state) } : state,
  };
}
