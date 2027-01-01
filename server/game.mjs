import { randomInt } from "node:crypto";

// 가로, 세로, 대각선으로 goal개를 이으면 이긴다. 오목은 휴대폰에서 누를 수 있게 9×9로 줄였다.
const BOARDS = {
  tictactoe: { size: 3, goal: 3 },
  omok: { size: 9, goal: 5 },
};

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

// 방금 둔 칸을 지나는 네 방향만 확인한다.
function findLine(board, size, goal, cell) {
  const row = Math.floor(cell / size);
  const column = cell % size;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const line = [cell];
    for (const sign of [1, -1]) {
      let r = row + dr * sign;
      let c = column + dc * sign;
      while (r >= 0 && r < size && c >= 0 && c < size
          && board[r * size + c] === board[cell]) {
        line.push(r * size + c);
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (line.length >= goal) return line;
  }
  return null;
}

// 방마다 하나씩 만들고 방과 함께 사라진다. 소켓을 쓰지 않으며 DB에도 저장하지 않는다.
// start, move, next, close는 요청을 반영했을 때만 true를 돌려준다.
export function createGame(players) {
  let game = null;
  // 판이나 문제가 바뀔 때마다 늘어난다. 늦게 도착하거나 동시에 누른 요청을 구분한다.
  let id = 0;
  let questions = [];

  const partnerOf = (player) => players.find((other) => other !== player);
  const isCurrent = (request) => game !== null && request?.id === id;

  function newBalance(round, matches) {
    // 한 방에서는 모든 문제를 낼 때까지 같은 문제를 다시 내지 않는다.
    if (!questions.length) questions = [...QUESTIONS];
    const [options] = questions.splice(randomInt(questions.length), 1);
    return { type: "balance", options, round, matches, picks: new Map() };
  }

  function newBoard(type, first) {
    const { size } = BOARDS[type];
    return {
      type, first, turn: first, board: Array(size * size).fill(null),
      last: null, line: [], winner: null, draw: false,
    };
  }

  const isFinished = () => game.type === "balance"
    ? game.picks.size === players.length
    : game.winner !== null || game.draw;

  return {
    isOpen: () => game !== null,

    start(player, request) {
      if (game) return false;
      const type = request?.type;
      if (type === "balance") game = newBalance(1, 0);
      else if (type === "tictactoe" || type === "omok") game = newBoard(type, player);
      else return false;
      id++;
      return true;
    },

    move(player, request) {
      if (!isCurrent(request) || isFinished()) return false;
      const { value } = request;
      if (!Number.isInteger(value)) return false;

      if (game.type === "balance") {
        if (value < 0 || value >= game.options.length || game.picks.has(player)) return false;
        game.picks.set(player, value);
        if (isFinished() && game.picks.get(partnerOf(player)) === value) game.matches++;
        return true;
      }

      if (game.turn !== player || game.board[value] !== null) return false;
      const { size, goal } = BOARDS[game.type];
      game.board[value] = player;
      game.last = value;
      game.line = findLine(game.board, size, goal, value) ?? [];
      if (game.line.length) game.winner = player;
      else if (!game.board.includes(null)) game.draw = true;
      else game.turn = partnerOf(player);
      return true;
    },

    // 밸런스 게임은 다음 문제, 보드게임은 선공을 바꿔 한 판 더.
    next(_player, request) {
      if (!isCurrent(request) || !isFinished()) return false;
      game = game.type === "balance"
        ? newBalance(game.round + 1, game.matches)
        : newBoard(game.type, partnerOf(game.first));
      id++;
      return true;
    },

    close(_player, request) {
      if (!isCurrent(request)) return false;
      game = null;
      return true;
    },

    // 받는 사람 기준의 상태. 둘 다 고르기 전에는 상대의 선택을 넣지 않는다.
    view(player) {
      if (!game) return null;
      const side = (owner) => owner === null ? null : owner === player ? "me" : "partner";
      const finished = isFinished();

      if (game.type === "balance") {
        const { type, options, round, matches, picks } = game;
        const partner = partnerOf(player);
        return {
          id, type, options, round, matches, finished,
          myPick: picks.get(player) ?? null,
          partnerPicked: picks.has(partner),
          partnerPick: finished ? picks.get(partner) : null,
        };
      }

      const { type, board, last, line } = game;
      return {
        id, type, last, line, finished,
        size: BOARDS[type].size,
        board: board.map(side),
        first: side(game.first),
        myTurn: !finished && game.turn === player,
        winner: side(game.winner), // 끝났는데 null이면 무승부
      };
    },
  };
}
