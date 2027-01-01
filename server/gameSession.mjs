import catalog from "./catalog.json" with { type: "json" };
import { createGame } from "./game.mjs";

const INVITE_PAUSE = 10000;
const MIN_REVIEW = 2000;
const AUTO_NEXT = 8000;

// 실서버와 모의 서버에서 같은 시간 규칙을 사용한다. 타이머는 방을 닫을 때 해제한다.
// games는 두 사람의 화면이 모두 지원하는 새 게임 목록이다.
export function createGameSession(clock, emit, games) {
  const game = createGame(games);
  let timer;
  let inviteUntil = 0;
  let review;
  let turnUntil = 0;
  let readyAt = 0;

  function expireTurn() {
    if (!turnUntil) return;
    const remaining = turnUntil - Date.now();
    if (remaining > 0) {
      timer = setTimeout(expireTurn, remaining);
      return;
    }
    clearTimeout(timer);
    turnUntil = 0;
    if (game.timeout()) publish(Date.now());
  }

  function startTurn(kind, opening) {
    const preparation = opening && kind === "gomoku" ? 3000 : 0;
    const now = Date.now();
    readyAt = now + preparation;
    const duration = catalog.turnSeconds[kind] * 1000 + preparation;
    turnUntil = now + duration;
    timer = setTimeout(expireTurn, duration);
  }

  function view(player) {
    const state = game.view(player);
    if (turnUntil) state.turnRemainingMs = Math.max(0, turnUntil - Date.now());
    if (state.phase === "invite") {
      state.invitePaused = !!inviteUntil;
      state.pauseLeftMs = Math.max(0, inviteUntil - Date.now());
    }
    if (review) {
      state.ready = review.ready[player];
      state.partnerReady = review.ready[1 - player];
      state.advanceInMs = Math.max(0, review.deadline - Date.now());
    }
    return state;
  }

  function publish(now) {
    const paused = !!inviteUntil || game.view(0).phase === "play";
    emit(view, clock.sync(paused, now));
  }

  function resumeInvite() {
    const deadline = inviteUntil;
    inviteUntil = 0;
    clock.sync(false, deadline);
    publish(Date.now());
  }

  function scheduleNext() {
    clearTimeout(timer);
    const { deadline, revision } = review;
    function advance() {
      if (!game.update(0, { action: "next", revision })) return;
      review = undefined;
      publish(Date.now());
    }
    const wait = deadline - Date.now();
    if (wait <= 0) {
      advance();
      return true;
    }
    timer = setTimeout(advance, wait);
    return false;
  }

  function update(player, request) {
    const now = Date.now();
    if (turnUntil && now < readyAt && request?.action === "move") return false;
    if (now >= clock.expiresAt) return false;
    // 이벤트 루프가 바빠 만료 콜백보다 요청이 먼저 도착해도 마감은 같다.
    if (turnUntil && now >= turnUntil) {
      expireTurn();
      return false;
    }
    if (request?.action === "next") {
      if (!review || request.revision !== review.revision || review.ready[player]) return false;
      review.ready[player] = true;
      if (review.ready.every(Boolean)) {
        review.deadline = review.start + MIN_REVIEW;
        if (scheduleNext()) return true;
      }
    } else {
      if (!game.update(player, request, now)) return false;
      clearTimeout(timer);
      if (inviteUntil && now >= inviteUntil) clock.sync(false, inviteUntil);
      inviteUntil = 0;
      review = undefined;
      const state = game.view(player);
      // 버전이 그대로면(오답 추측) 제한 시간을 새로 시작하지 않고 이어 간다.
      const sameTurn = turnUntil && state.revision === request.revision;
      if (!sameTurn) turnUntil = 0;
      if (request.action === "spin") {
        timer = setTimeout(() => {
          if (game.timeout()) publish(Date.now());
        }, 3400);
      } else if (sameTurn) {
        timer = setTimeout(expireTurn, turnUntil - now);
      } else if (state.phase === "play" && catalog.turnSeconds[state.kind]) {
        startTurn(state.kind, request.action === "accept");
      } else if (state.phase === "invite") {
        inviteUntil = now + INVITE_PAUSE;
        timer = setTimeout(resumeInvite, INVITE_PAUSE);
      } else if (state.phase === "play" && state.kind === "balance" && state.partnerPick !== null) {
        review = { start: now, deadline: now + AUTO_NEXT, revision: state.revision, ready: [false, false] };
        scheduleNext();
      }
    }
    publish(now);
    return true;
  }

  return { view, update, stop: () => { clearTimeout(timer); turnUntil = 0; } };
}
