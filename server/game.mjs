import catalog from "./catalog.json" with { type: "json" };
import { createBalance } from "./balance.mjs";
import { createBaseball } from "./games/baseball.mjs";
import { createBoard } from "./games/board.mjs";
import { createDarts } from "./games/darts.mjs";
import { createProfile } from "./games/profile.mjs";
import { createWheel } from "./games/wheel.mjs";
import { createWord } from "./games/word.mjs";
import { createYacht } from "./games/yacht.mjs";

// 배포 전에 열어 둔 화면이 모르는 게임. 두 사람의 화면이 모두 지원할 때만 초대할 수 있다.
const newGames = new Map([["baseball", createBaseball], ["word", createWord], ["profile", createProfile],
  ["darts", createDarts], ["yacht", createYacht]]);

// 클라이언트가 보낸 목록에서 두 사람이 함께 할 수 있는 새 게임만 고른다.
export function sharedGames(...lists) {
  return [...newGames.keys()].filter(kind => lists.every(list => Array.isArray(list) && list.includes(kind)));
}

// 초대, 수락, 취소, 기권과 버전을 관리하고 나머지는 게임별 파일에 맡긴다.
// 한 채팅방에서 두 참가자의 순서는 바뀌지 않는다. 소켓 ID는 게임에 노출하지 않는다.
//
// 게임별 파일이 제공하는 것 (참가자 번호는 0과 1, state.host는 초대한 사람)
//   start(match)                수락했을 때 더할 상태. match는 그때의 버전이고 한 판 동안 바뀌지 않는다.
//   act(state, player, request, now)
//                               거부하면 null, 아니면 { state, bump }. bump가 참이면 버전을 올린다.
//   resign(state, player)       기권한 뒤의 상태. 그만둘 수 없으면 null
//   timeout(state)              서버가 예약한 시간이 지난 뒤의 상태. 바꿀 것이 없으면 null, 예약이 없는 게임은 생략한다.
//   view(state, player)         이 참가자에게 보낼 상태. 숨길 값은 여기서 뺀다.
export function createGame(extra = []) {
  let state = { revision: 0, phase: "idle" };
  const games = new Map([
    ["tic", createBoard("tic")],
    ["gomoku", createBoard("gomoku")],
    ["balance", createBalance()],
    ["wheel", createWheel()],
    ...extra.map(kind => [kind, newGames.get(kind)()]),
  ]);

  function update(player, request, now = Date.now()) {
    if (request?.revision !== state.revision) return false;
    const { phase, host, kind } = state;
    const game = games.get(kind);
    const revision = state.revision + 1;
    switch (request.action) {
      case "invite":
        if (phase !== "idle" && phase !== "over") return false;
        if (!games.has(request.kind)) return false;
        if (request.kind === "gomoku" && request.turnSeconds !== undefined
          && !catalog.gomokuSeconds.includes(request.turnSeconds)) return false;
        state = { phase: "invite", kind: request.kind, host: player, revision };
        // 오목은 초대한 사람이 한 수의 제한 시간을 고른다. 한 판이 끝날 때까지 상태에 남는다.
        if (request.kind === "gomoku") state.turnSeconds = request.turnSeconds ?? catalog.turnSeconds.gomoku;
        return true;
      case "cancel":
        if (phase !== "invite") return false;
        state = { phase: "idle", reason: player === host ? "cancel" : "decline", revision };
        return true;
      case "accept":
        if (phase !== "invite" || player === host) return false;
        state = { ...state, ...game.start(revision), phase: "play", revision };
        return true;
      case "resign": {
        const result = phase === "play" && game.resign(state, player);
        if (!result) return false;
        state = { ...result, revision };
        return true;
      }
      default: {
        const result = phase === "play" && game.act(state, player, request, now);
        if (!result) return false;
        state = result.bump ? { ...result.state, revision } : result.state;
        return true;
      }
    }
  }

  function view(player) {
    const playing = state.phase === "play" || state.phase === "over";
    const { host, ...visible } = playing ? games.get(state.kind).view(state, player) : state;
    return host === undefined ? visible : { ...visible, mine: player === host ? 1 : 2 };
  }

  // 서버 시계만 호출한다. 클라이언트의 game_action으로는 시간패나 룰렛 종료를 선언할 수 없다.
  function timeout() {
    const result = state.phase === "play" && games.get(state.kind).timeout?.(state);
    if (!result) return false;
    state = { ...result, revision: state.revision + 1 };
    return true;
  }
  return { update, view, timeout };
}
