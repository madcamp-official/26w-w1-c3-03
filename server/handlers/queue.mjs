import { publicTitle } from "../achievements.mjs";
import { USER_STATUS } from "../state.mjs";
import { matchWaitingUsers } from "../services/matching.mjs";

export function registerQueueHandlers(socket, context) {
  const { state } = context;

  socket.on("join_queue", preference => {
    const user = state.users.get(socket.id);
    if (!user || user.status !== USER_STATUS.IDLE) return;

    socket.data.cat = preference?.cat;
    socket.data.title = publicTitle(preference?.title);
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
