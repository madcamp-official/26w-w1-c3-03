import catalog from "./catalog.json" with { type: "json" };
import { createGame } from "./game.mjs";

const INVITE_PAUSE = 10000;
const AUTO_NEXT = 3000;
// 수락한 뒤 3초를 세고 시작하는 게임
const prepared = ["tic", "gomoku", "baseball", "word"];

// 실서버와 모의 서버에서 같은 시간 규칙을 사용한다. 타이머는 방을 닫을 때 해제한다.
// games는 두 사람의 화면이 모두 지원하는 새 게임 목록이다. onStart(kind)는 초대를 수락해 한 판이 시작될 때마다 부른다.
export function createGameSession(clock, emit, games, onStart = () => {}) {
  const game = createGame(games);
  let timer;
  let inviteUntil = 0;
  // 양쪽이 한 방에서 공유한다. 초대를 취소해도 쓴 시간은 돌려주지 않는다.
  let inviteBudget = INVITE_PAUSE;
  let advanceAt = 0;
  let turnUntil = 0;
  let wheelExtended = false;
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
    if (!game.timeout()) return;
    // 텔레파시 게임과 상대 맞추기는 시간이 지나도 게임이 이어진다.
    const state = game.view(0);
    if (state.phase === "play") {
      if (state.kind === "balance") startReview(state.revision);
      else startTurn(state);
    }
    publish(Date.now());
  }

  function startTurn({ kind, stage, turnSeconds }, opening) {
    const preparation = opening && prepared.includes(kind) ? catalog.prepareSeconds * 1000 : 0;
    const now = Date.now();
    readyAt = now + preparation;
    const limit = turnSeconds ?? catalog.turnSeconds[stage === "setup" ? "profileSetup" : kind];
    const duration = limit * 1000 + preparation;
    turnUntil = now + duration;
    timer = setTimeout(expireTurn, duration);
  }

  function startReview(revision) {
    advanceAt = Date.now() + AUTO_NEXT;
    timer = setTimeout(() => {
      if (!game.update(0, { action: "next", revision })) return;
      advanceAt = 0;
      if (game.view(0).phase === "play") startTurn({ kind: "balance" });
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
    inviteBudget = 0;
    inviteUntil = 0;
    clock.sync(false, deadline);
    publish(Date.now());
  }

  function update(player, request) {
    const now = Date.now();
    if (inviteUntil && now >= inviteUntil) {
      clearTimeout(timer);
      resumeInvite();
    }
    if (turnUntil && now < readyAt && ["move", "guess"].includes(request?.action)) return false;
    if (now >= clock.expiresAt) return false;
    // 이벤트 루프가 바빠 만료 콜백보다 요청이 먼저 도착해도 마감은 같다.
    if (turnUntil && now >= turnUntil) {
      expireTurn();
      return false;
    }
    // Only the server timer can advance a revealed round.
    if (request?.action === "next") return false;
    if (!game.update(player, request, now)) return false;
    clearTimeout(timer);
    if (inviteUntil) inviteBudget = Math.min(inviteBudget, inviteUntil - now);
    inviteUntil = 0;
    advanceAt = 0;
    const state = game.view(player);
    const revealed = state.phase === "play" && state.kind === "balance" && state.partnerPick !== null;
    // 버전이 그대로면(오답 추측, 텔레파시의 첫 답변) 제한 시간을 새로 시작하지 않고 이어 간다.
    // 룰렛은 첫 제출 때 버전은 유지하되 상대에게 새로 60초를 준다.
    if (request.action === "accept") wheelExtended = false;
    // 메뉴 수정과 재확정으로 대기 시간을 계속 연장할 수 없게 한다.
    const firstSubmission = request.action === "submitMenus" && !wheelExtended;
    if (firstSubmission) wheelExtended = true;
    const sameTurn = turnUntil && !revealed && !firstSubmission && state.revision === request.revision;
    if (!sameTurn) turnUntil = 0;
    if (request.action === "spin") {
      timer = setTimeout(() => {
        if (game.timeout()) publish(Date.now());
      }, 3400);
    } else if (revealed) {
      startReview(state.revision);
    } else if (sameTurn) {
      timer = setTimeout(expireTurn, turnUntil - now);
    } else if (state.phase === "play" && catalog.turnSeconds[state.kind]) {
      startTurn(state, request.action === "accept");
    } else if (state.phase === "invite" && inviteBudget > 0) {
      inviteUntil = now + inviteBudget;
      timer = setTimeout(resumeInvite, inviteBudget);
    }
    publish(now);
    if (request.action === "accept") onStart(state.kind);
    return true;
  }

  return { view, update, stop: () => { clearTimeout(timer); turnUntil = advanceAt = 0; } };
}
