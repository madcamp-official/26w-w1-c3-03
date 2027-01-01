import { publicTitle } from "../achievements.mjs";
import { sessionOwner } from "../auth.mjs";
import { USER_STATUS } from "../state.mjs";
import { matchWaitingUsers } from "../services/matching.mjs";

export function registerQueueHandlers(socket, context) {
  const { state, store } = context;

  socket.on("join_queue", preference => {
    const user = state.users.get(socket.id);
    if (!user || user.status !== USER_STATUS.IDLE) return;

    socket.data.again?.clear("closed");
    socket.data.canRepeat = preference?.canRepeat === true;

    // 계정은 세션 종료 시 대기를 취소할 때만 쓰고, 대화 기록과 연결하지 않는다.
    const sessionId = preference?.sessionId;
    socket.data.account = typeof sessionId === "string" ? sessionOwner(store.database, sessionId) : undefined;
    // 이미 종료된 세션이면 대기열에 넣지 않는다. 화면은 이 연결 해제를 세션 종료로 처리한다.
    if (socket.data.account === null) return socket.disconnect();

    socket.data.cat = preference?.cat;
    socket.data.title = publicTitle(preference?.title);
    socket.data.games = preference?.games;
    socket.data.queuedAt = Date.now();
    state.waitingQueue.add(socket.id);
    user.status = USER_STATUS.WAITING;

    // 즉시 매칭되는 사용자도 waiting을 먼저 받아야 프론트가 matched를 처리한다.
    socket.emit("waiting");
    matchWaitingUsers(context);
  });

  socket.on("leave_queue", () => {
    const user = state.users.get(socket.id);
    if (!user || user.status !== USER_STATUS.WAITING) return;

    state.waitingQueue.delete(socket.id);
    user.status = USER_STATUS.IDLE;
  });
}
