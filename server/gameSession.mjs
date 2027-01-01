import { createGame } from "./game.mjs";

const INVITE_PAUSE = 10000;
const MIN_REVIEW = 2000;
const AUTO_NEXT = 8000;

// 실서버와 모의 서버에서 같은 시간 규칙을 사용한다. 타이머는 방을 닫을 때 해제한다.
export function createGameSession(clock, emit) {
  const game = createGame();
  let timer;
  let inviteUntil = 0;
  let review;

  function view(player) {
    const state = game.view(player);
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
    if (now >= clock.expiresAt) return false;
    if (request?.action === "next") {
      if (!review || request.revision !== review.revision || review.ready[player]) return false;
      review.ready[player] = true;
      if (review.ready.every(Boolean)) {
        review.deadline = review.start + MIN_REVIEW;
        if (scheduleNext()) return true;
      }
    } else {
      if (!game.update(player, request)) return false;
      clearTimeout(timer);
      if (inviteUntil && now >= inviteUntil) clock.sync(false, inviteUntil);
      inviteUntil = 0;
      review = undefined;
      const state = game.view(player);
      if (state.phase === "invite") {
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

  return { view, update, stop: () => clearTimeout(timer) };
}
