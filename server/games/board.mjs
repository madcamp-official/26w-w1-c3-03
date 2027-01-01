import { forbiddenMoves, gomokuWin } from "../renju.mjs";

const CENTER = 112;

// 틱택토("tic")와 오목("gomoku"). 초대한 사람이 1(X 또는 흑돌)로 먼저 둔다.
export function createBoard(kind) {
  const gomoku = kind === "gomoku";
  const stone = (state, player) => player === state.host ? 1 : 2;

  function end(state, winner, reason) {
    const { forbidden, ...rest } = state;
    return { ...rest, phase: "over", winner, reason };
  }

  return {
    start: () => ({ turn: 1, board: Array(gomoku ? 225 : 9).fill(0) }),

    act(state, player, { action, at }) {
      const { board, turn, forbidden, ...rest } = state;
      if (action !== "move" || turn !== stone(state, player)
        || !Number.isInteger(at) || board[at] !== 0) return null;
      if (gomoku && ((state.last === undefined && at !== CENTER) || forbidden?.[at])) return null;
      board[at] = turn;
      const line = gomoku ? gomokuWin(board, at) : ticLine(board, at);
      const next = { ...rest, board, last: at, turn: 3 - turn };
      if (gomoku && turn === 2 && !line.length) next.forbidden = forbiddenMoves(board);
      if (line.length || !board.some((v, i) => !v && !next.forbidden?.[i])) {
        Object.assign(next, { phase: "over", winner: line.length ? turn : 0, line });
      }
      return { state: next, bump: true };
    },

    resign: (state, player) => end(state, 3 - stone(state, player), "resign"),
    timeout: state => end(state, 3 - state.turn, "timeout"),
    view: state => state,
  };
}

function ticLine(board, at) {
  const size = 3;
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const line = [at];
    for (const sign of [-1, 1]) {
      let x = at % size, y = Math.floor(at / size);
      while (true) {
        x += dx * sign;
        y += dy * sign;
        const index = y * size + x;
        if (x < 0 || x >= size || y < 0 || y >= size || board[index] !== board[at]) break;
        line.push(index);
      }
    }
    if (line.length === size) return line;
  }
  return [];
}
