import pieces from "../closet.json" with { type: "json" };
import { publicTitle } from "../achievements.mjs";
import { sessionOwner } from "../auth.mjs";
import { USER_STATUS } from "../state.mjs";
import { matchWaitingUsers } from "../services/matching.mjs";

export function registerQueueHandlers(socket, context) {
  const { state, store } = context;

  function join(preference, session) {
    const user = state.users.get(socket.id);
    if (!user || user.status !== USER_STATUS.IDLE) return;

    socket.data.again?.clear("closed");
    socket.data.canRepeat = preference?.canRepeat === true;

    // 세션 종료 시 대기 취소와 옷장 이용 여부만 확인하고 대화 기록과 연결하지 않는다.
    const sessionId = preference?.sessionId;
    socket.data.account = typeof sessionId !== "string" ? undefined
      : store.driver === "dynamodb" ? session?.username ?? null : sessionOwner(store.database, sessionId);
    // 이미 종료된 세션이면 대기열에 넣지 않는다. 화면은 이 연결 해제를 세션 종료로 처리한다.
    if (socket.data.account === null) return socket.disconnect();

    socket.data.cat = preference?.cat;
    socket.data.title = publicTitle(preference?.title);
    socket.data.games = preference?.games;
    // 칭호처럼 장식만 공유한다. 경로나 임의 문구 대신 부위마다 등록된 ID 하나만 허용한다.
    const outfit = new Map();
    if (socket.data.account && Array.isArray(preference?.outfit)) {
      for (const id of preference.outfit.slice(0, 3)) {
        if (typeof id !== "string" || !Object.hasOwn(pieces, id)) continue;
        const { slot } = pieces[id];
        if (!outfit.has(slot)) outfit.set(slot, id);
      }
    }
    socket.data.outfit = outfit.size ? [...outfit.values()] : undefined;
    socket.data.outfitSession = outfit.size ? sessionId : undefined;
    socket.data.outfitExpiresAt = session?.expiresAt;
    socket.data.queuedAt = Date.now();
    state.waitingQueue.add(socket.id);
    user.status = USER_STATUS.WAITING;

    // 즉시 매칭되는 사용자도 waiting을 먼저 받아야 프론트가 matched를 처리한다.
    socket.emit("waiting");
    matchWaitingUsers(context);
  }

  let requestVersion = 0;
  socket.on("join_queue", preference => {
    if (store.driver !== "dynamodb") return join(preference);
    const user = state.users.get(socket.id);
    if (user?.status !== USER_STATUS.IDLE) return;
    const version = ++requestVersion;
    const task = (async () => {
      let session;
      if (typeof preference?.sessionId === "string") {
        // 인증 조회 도중 관리자가 세션을 취소했다면 이전 조회 결과로 대기열에 들어가지 않는다.
        for (let attempt=0; ; attempt++) {
          const revision=context.sessionRevision;
          session=await store.database.accounts.session(preference.sessionId, Date.now());
          if (revision===context.sessionRevision) break;
          if (attempt>=2) throw new Error("Session changed during queue authorization");
        }
      }
      if (!socket.connected || version !== requestVersion || state.users.get(socket.id) !== user || user.status !== USER_STATUS.IDLE) return;
      join(preference,session);
    })().catch(() => { if (socket.connected && version === requestVersion) socket.disconnect(); });
    store.track(task);
  });

  socket.on("leave_queue", () => {
    requestVersion++;
    const user = state.users.get(socket.id);
    if (!user || user.status !== USER_STATUS.WAITING) return;

    state.waitingQueue.delete(socket.id);
    user.status = USER_STATUS.IDLE;
  });
}
