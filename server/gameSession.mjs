import catalog from "./catalog.json" with { type: "json" };
import { createGame } from "./game.mjs";

const INVITE_PAUSE = 10000;
const AUTO_NEXT = 3000;

// 실서버와 모의 서버에서 같은 시간 규칙을 사용한다. 타이머는 방을 닫을 때 해제한다.
export function createGameSession(clock, emit) {
  const game = createGame();
  let timer;
  let inviteUntil = 0;
  let advanceAt = 0;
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
    if (game.timeout()) {
      const state = game.view(0);
      if (state.kind === "balance") startReview(state.revision);
      publish(Date.now());
    }
  }

  function startTurn(kind, opening) {
    const preparation = opening && kind === "gomoku" ? 3000 : 0;
    const now = Date.now();
    readyAt = now + preparation;
    const duration = catalog.turnSeconds[kind] * 1000 + preparation;
    turnUntil = now + duration;
    timer = setTimeout(expireTurn, duration);
  }

  function startReview(revision) {
    advanceAt = Date.now() + AUTO_NEXT;
    timer = setTimeout(() => {
      if (!game.update(0, { action: "next", revision })) return;
      advanceAt = 0;
      if (game.view(0).phase === "play") startTurn("balance");
      publish(Date.now());
    }, AUTO_NEXT);
  }

  function view(player) {
    const state = game.view(player);
    if (turnUntil) state.turnRemainingMs = Math.max(0, turnUntil - Date.now());
    if (state.phase === "invite") {
      state.invitePaused = !!inviteUntil;
      state.pauseLeftMs = Math.max(0, inviteUntil - Date.now());
    }
    if (advanceAt) state.advanceInMs = Math.max(0, advanceAt - Date.now());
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

  function update(player, request) {
    const now = Date.now();
    if (turnUntil && now < readyAt && request?.action === "move") return false;
    if (now >= clock.expiresAt) return false;
    // 이벤트 루프가 바빠 만료 콜백보다 요청이 먼저 도착해도 마감은 같다.
    if (turnUntil && now >= turnUntil) {
      expireTurn();
      return false;
    }
    // Only the server timer can advance a revealed round.
    if (request?.action === "next") return false;
    if (!game.update(player, request)) return false;
    // 첫 답변은 상대에게 알리되 두 사람의 공통 마감 시각을 바꾸지 않는다.
    if (request.action === "pick" && game.view(player).partnerPick === null) {
      publish(now);
      return true;
    }
    clearTimeout(timer);
    if (inviteUntil && now >= inviteUntil) clock.sync(false, inviteUntil);
    inviteUntil = 0;
    advanceAt = 0;
    const state = game.view(player);
    turnUntil = 0;
    if (request.action === "spin") {
      timer = setTimeout(() => {
        if (game.finishSpin()) publish(Date.now());
      }, 3400);
    } else if (state.phase === "play" && state.board) {
      startTurn(state.kind, request.action === "accept");
    } else if (state.phase === "invite") {
      inviteUntil = now + INVITE_PAUSE;
      timer = setTimeout(resumeInvite, INVITE_PAUSE);
    } else if (state.phase === "play" && state.kind === "balance") {
      if (state.partnerPick === null) startTurn("balance");
      else startReview(state.revision);
    }
    publish(now);
    return true;
  }

  return { view, update, stop: () => { clearTimeout(timer); turnUntil = advanceAt = 0; } };
}
