import { randomInt } from "node:crypto";
import { forbiddenMoves, gomokuWin } from "./renju.mjs";
import { createBalance } from "./balance.mjs";

// 한 채팅방에서 두 참가자의 순서는 바뀌지 않는다. 소켓 ID는 게임에 노출하지 않는다.
export function createGame() {
  let state = { revision: 0, phase: "idle" };
  const balance = createBalance();

  function update(player, request) {
    if (request?.revision !== state.revision) return false;
    const { phase, host, board, turn, kind, revision } = state;
    const next = revision + 1;
    switch (request.action) {
      case "invite":
        if (phase !== "idle" && phase !== "over") return false;
        if (!["tic", "gomoku", "balance", "wheel"].includes(request.kind)) return false;
        state = { phase: "invite", kind: request.kind, host: player, revision: next };
        break;
      case "cancel":
        if (phase !== "invite") return false;
        state = { phase: "idle", reason: player === host ? "cancel" : "decline", revision: next };
        break;
      case "accept":
        if (phase !== "invite" || player === host) return false;
        if (kind === "wheel") {
          state = { ...state, phase: "play", menus: [null, null], revision: next };
          break;
        }
        if (kind === "balance") {
          state = { ...state, ...balance.start(), phase: "play", revision: next };
          break;
        }
        state = { ...state, phase: "play", turn: 1, board: Array(kind === "tic" ? 9 : 225).fill(0), revision: next };
        break;
      case "editMenus":
        if (phase !== "play" || kind !== "wheel" || !state.menus[player] || state.menus[1 - player]) return false;
        state.menus[player] = null;
        break;
      case "submitMenus": {
        if (phase !== "play" || kind !== "wheel" || state.menus[player]) return false;
        const items = request.items;
        if (!Array.isArray(items) || items.length !== 3 || !items.every(item =>
          typeof item === "string" && item.length <= 12 && !/[\p{Cc}\p{Cf}]/u.test(item))) return false;
        const names = items.map(item => item.normalize("NFC").trim().replace(/\s+/g, " "));
        if (names.includes("") || new Set(names.map(name => name.toLowerCase())).size !== 3) return false;
        // Keep the revision until both submissions arrive, even on simultaneous clicks.
        state.menus[player] = names;
        if (state.menus.every(Boolean)) state.revision = next;
        break;
      }
      case "spin":
        if (phase !== "play" || kind !== "wheel" || !state.menus.every(Boolean) || state.index != null) return false;
        state = { ...state, index: randomInt(6), revision: next };
        break;
      case "resign":
        if (phase !== "play") return false;
        if (kind === "wheel") {
          if (state.index != null) return false;
          state = { phase: "idle", revision: next };
          break;
        }
        if (kind === "balance") {
          state = { ...state, phase: "over", revision: next }; // 승패 없이 그만둔다.
          break;
        }
        state = { ...state, phase: "over", winner: player === host ? 2 : 1, reason: "resign", revision: next };
        delete state.forbidden;
        break;
      case "pick":
        // 둘이 동시에 골라도 모두 반영되도록 한 문제 안에서는 버전을 올리지 않는다.
        return phase === "play" && kind === "balance" && balance.pick(state, player, request.at);
      case "next": {
        const result = phase === "play" && kind === "balance" && balance.next(state);
        if (!result) return false;
        state = { ...state, ...result, revision: next };
        break;
      }
      case "move": {
        const at = request.at;
        if (phase !== "play" || !board || turn !== (player === host ? 1 : 2)
          || !Number.isInteger(at) || board[at] !== 0) return false;
        if (kind === "gomoku" && ((state.last === undefined && at !== 112) || state.forbidden?.[at])) return false;
        board[at] = turn;
        const line = kind === "gomoku" ? gomokuWin(board, at) : ticLine(board, at);
        state = { ...state, revision: next, last: at, turn: 3 - turn };
        if (kind === "gomoku") {
          delete state.forbidden;
          if (turn === 2 && !line.length) state.forbidden = forbiddenMoves(board);
        }
        if (line.length || !board.some((v, i) => !v && !state.forbidden?.[i])) {
          Object.assign(state, { phase: "over", winner: line.length ? turn : 0, line });
        }
        break;
      }
      default: return false;
    }
    return true;
  }

  function finishSpin() {
    if (state.phase !== "play" || state.kind !== "wheel" || state.index == null) return false;
    state = { ...state, phase: "over", revision: state.revision + 1 };
    return true;
  }

  function view(player) {
    if (state.menus) {
      const { menus, host, ...game } = state;
      return { ...game, mine: player === host ? 1 : 2, mineReady: !!menus[player],
        partnerReady: !!menus[1 - player], items: menus.every(Boolean) ? menus.flat() : [] };
    }
    const { host, ...game } = state.picks ? balance.view(state, player) : state;
    return host === undefined ? game : { ...game, mine: player === host ? 1 : 2 };
  }
  // 서버 시계만 호출한다. 클라이언트의 game_action으로는 시간패를 선언할 수 없다.
  function timeout() {
    if (state.phase === "play" && state.kind === "balance") return balance.timeout(state);
    if (state.phase !== "play" || !state.board) return false;
    state = { ...state, phase: "over", winner: 3 - state.turn, reason: "timeout", revision: state.revision + 1 };
    delete state.forbidden;
    return true;
  }
  return { update, view, timeout, finishSpin };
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
