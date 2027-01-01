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
  // 음식
  ["김치찌개", "된장찌개"],
  ["떡볶이", "순대"],
  ["피자", "햄버거"],
  ["삼겹살", "소고기"],
  ["초밥", "회"],
  ["국밥", "파스타"],
  ["팥붕어빵", "슈크림 붕어빵"],
  ["아이스 음료", "따뜻한 음료"],
  ["커피", "차"],
  ["콜라", "사이다"],
  ["초콜릿", "젤리"],
  ["바삭한 감튀", "눅눅한 감튀"],
  ["파인애플 피자 찬성", "파인애플 피자 반대"],
  ["단짠", "맵단"],
  ["딱딱한 복숭아", "말랑한 복숭아"],
  ["완숙 달걀", "반숙 달걀"],
  // 일상과 취향
  ["봄", "가을"],
  ["비 오는 날", "눈 오는 날"],
  ["집에서 쉬기", "밖에서 놀기"],
  ["영화관", "집에서 OTT"],
  ["영화", "드라마"],
  ["노래방", "PC방"],
  ["놀이공원", "워터파크"],
  ["책", "웹툰"],
  ["발라드", "댄스곡"],
  ["도시 여행", "자연 여행"],
  ["창가 자리", "통로 자리"],
  ["아침 샤워", "저녁 샤워"],
  ["알람 한 개", "알람 열 개"],
  ["미리 하기", "벼락치기"],
  ["다크 모드", "라이트 모드"],
  ["프론트엔드", "백엔드"],
  // 성격과 관계
  ["소수와 깊게", "여럿과 넓게"],
  ["먼저 연락하기", "연락 기다리기"],
  ["공감이 먼저", "해결이 먼저"],
  ["바로 답장", "나중에 답장"],
  ["칭찬 듣기", "선물 받기"],
  // 상상
  ["하늘 날기", "마음 읽기"],
  ["시간 멈추기", "시간 되돌리기"],
  ["평생 여름", "평생 겨울"],
  ["평생 양치 금지", "평생 샤워 금지"],
  ["폰 없이 한 달", "친구 없이 한 달"],
  ["지금 10억", "10년 뒤 100억"],
  ["동물과 대화", "모든 외국어 능통"],
  ["우주 여행", "심해 탐험"],
  ["좀비 세상", "공룡 세상"],
];

// 둘이 동시에 고르는 텔레파시 게임. 참가자는 0과 1이다.
export function createBalance() {
  let deck = [];

  function round(number, matches, history) {
    // 한 방에서는 모든 문제를 낼 때까지 같은 문제를 다시 내지 않는다.
    // 게임 도중에 다시 채울 때는 이번 게임에서 이미 나온 문제를 뺀다.
    if (!deck.length) deck = QUESTIONS.filter(question => !history.some(({ options }) => options === question));
    const [options] = deck.splice(randomInt(deck.length), 1);
    return { history, options, timedOut: false, round: number, matches, picks: [null, null] };
  }

  const revealed = ({ picks }) => !picks.includes(null);

  const balance = {
    start: () => round(1, 0, []),

    act(game, player, { action, at }) {
      // 둘이 동시에 골라도 모두 반영되도록 한 문제 안에서는 버전을 올리지 않는다.
      if (action === "pick") return balance.pick(game, player, at) ? { state: game, bump: false } : null;
      const result = action === "next" && balance.next(game);
      return result ? { state: { ...game, ...result }, bump: true } : null;
    },

    // 승패 없이 그만둔다.
    resign: game => ({ ...game, phase: "over" }),

    pick(game, player, at) {
      if (game.timedOut || game.picks[player] !== null || (at !== 0 && at !== 1)) return false;
      game.picks[player] = at;
      if (revealed(game)) {
        if (game.picks[0] === game.picks[1]) game.matches++;
        game.history.push({ options: game.options, picks: [...game.picks] });
      }
      return true;
    },

    timeout(game) {
      if (game.timedOut || revealed(game)) return null;
      return { ...game, timedOut: true, history: [...game.history, { options: game.options, picks: [...game.picks] }] };
    },

    next(game) {
      if (!game.timedOut && !revealed(game)) return null;
      return game.round === ROUNDS ? { phase: "over" } : round(game.round + 1, game.matches, game.history);
    },

    // 둘 다 고르기 전에는 상대의 선택을 넣지 않는다.
    view({ picks, history, ...game }, player) {
      const open = revealed({ picks });
      return {
        ...game,
        review: game.phase === "over" ? history.map(({ options, picks }) => ({
          options, myPick: picks[player], partnerPick: picks.includes(null) ? null : picks[1 - player],
        })) : undefined,
        rounds: ROUNDS,
        answered: history.filter(revealed).length,
        myPick: picks[player],
        partnerPicked: picks[1 - player] !== null,
        partnerPick: open ? picks[1 - player] : null,
      };
    },
  };
  return balance;
}
