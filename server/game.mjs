// 한 채팅방에서 두 참가자의 순서는 바뀌지 않는다. 소켓 ID는 게임에 노출하지 않는다.
export function createGame() {
  let state = { revision: 0, phase: "idle" };

  function update(player, request) {
    if (request?.revision !== state.revision) return false;
    const { phase, host, board, turn, kind, revision } = state;
    const next = revision + 1;
    switch (request.action) {
      case "invite":
        if (phase !== "idle" && phase !== "over") return false;
        if (!["tic", "gomoku"].includes(request.kind)) return false;
        state = { phase: "invite", kind: request.kind, host: player, revision: next };
        break;
      case "cancel":
        if (phase !== "invite") return false;
        state = { phase: "idle", reason: player === host ? "cancel" : "decline", revision: next };
        break;
      case "accept":
        if (phase !== "invite" || player === host) return false;
        state = { ...state, phase: "play", turn: 1, board: Array(kind === "tic" ? 9 : 225).fill(0), revision: next };
        break;
      case "resign":
        if (phase !== "play") return false;
        state = { ...state, phase: "over", winner: player === host ? 2 : 1, reason: "resign", revision: next };
        break;
      case "move": {
        const at = request.at;
        if (phase !== "play" || turn !== (player === host ? 1 : 2)
          || !Number.isInteger(at) || board[at] !== 0) return false;
        board[at] = turn;
        const line = winningLine(board, at, kind === "tic" ? 3 : 15);
        state = { ...state, revision: next, last: at, turn: 3 - turn };
        if (line.length || !board.includes(0)) {
          Object.assign(state, { phase: "over", winner: line.length ? turn : 0, line });
        }
        break;
      }
      default: return false;
    }
    return true;
  }

  function view(player) {
    const { host, ...game } = state;
    return host === undefined ? game : { ...game, mine: player === host ? 1 : 2 };
  }
  return { update, view };
}

function winningLine(board, at, size) {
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
    if (line.length >= (size === 3 ? 3 : 5)) return line;
  }
  return [];
}
