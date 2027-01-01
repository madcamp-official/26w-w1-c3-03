import { randomInt } from "node:crypto";

const ROUNDS = 5;
const QUESTIONS = [
  ["짜장", "짬뽕"],
  ["부먹", "찍먹"],
  ["물냉면", "비빔냉면"],
  ["후라이드", "양념"],
  ["민초 좋아", "민초 싫어"],
  ["산", "바다"],
  ["여름", "겨울"],
  ["아침형 인간", "저녁형 인간"],
  ["강아지", "고양이"],
  ["전화", "문자"],
  ["계획 여행", "즉흥 여행"],
  ["평생 라면 금지", "평생 치킨 금지"],
  ["과거로 가기", "미래로 가기"],
  ["투명 인간", "순간 이동"],
];

// 둘이 동시에 고르는 텔레파시 게임. 참가자는 0과 1이다.
export function createBalance() {
  let deck = [];

  function round(number, matches, history) {
    // 한 방에서는 모든 문제를 낼 때까지 같은 문제를 다시 내지 않는다.
    if (!deck.length) deck = [...QUESTIONS];
    const [options] = deck.splice(randomInt(deck.length), 1);
    return { history, options, round: number, matches, picks: [null, null] };
  }

  const revealed = ({ picks }) => !picks.includes(null);

  return {
    start: () => round(1, 0, []),

    pick(game, player, at) {
      if (game.picks[player] !== null || (at !== 0 && at !== 1)) return false;
      game.picks[player] = at;
      if (revealed(game)) {
        if (game.picks[0] === game.picks[1]) game.matches++;
        game.history.push({ options: game.options, picks: [...game.picks] });
      }
      return true;
    },

    // 둘 다 고른 뒤에만 넘어간다. 마지막 문제였다면 게임이 끝난다.
    next(game) {
      if (!revealed(game)) return null;
      return game.round === ROUNDS ? { phase: "over" } : round(game.round + 1, game.matches, game.history);
    },

    // 둘 다 고르기 전에는 상대의 선택을 넣지 않는다.
    view({ picks, history, ...game }, player) {
      const open = revealed({ picks });
      return {
        ...game,
        review: game.phase === "over" ? history.map(({ options, picks }) => ({
          options, myPick: picks[player], partnerPick: picks[1 - player],
        })) : undefined,
        rounds: ROUNDS,
        answered: open ? game.round : game.round - 1,
        myPick: picks[player],
        partnerPicked: picks[1 - player] !== null,
        partnerPick: open ? picks[1 - player] : null,
      };
    },
  };
}
