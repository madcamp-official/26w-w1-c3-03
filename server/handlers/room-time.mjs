import { USER_STATUS } from "../state.mjs";
import { expireRoomIfNeeded } from "../services/rooms.mjs";
import { getRoomTime } from "../services/room-time.mjs";

export function registerRoomTimeHandlers(socket, context) {
  const { state, now } = context;

  socket.on("get_room_time", (...args) => {
    const reply = args.at(-1);
    if (typeof reply !== "function") return;
    if (args.length !== 1) {
      reply({ ok: false, error: { code: "INVALID_REQUEST" } });
      return;
    }

    const user = state.users.get(socket.id);
    const room = state.rooms.get(user?.roomId);
    if (user?.status !== USER_STATUS.CHATTING
        || !room?.participants.some((member) => member.socketId === socket.id)) {
      reply({ ok: false, error: { code: "NOT_IN_ROOM" } });
      return;
    }

    const serverNow = now();
    reply({
      ok: true,
      data: getRoomTime(room, serverNow),
    });
    expireRoomIfNeeded(room, context);
  });
}
