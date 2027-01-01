import { findRoom, syncRoomTimer } from "../services/rooms.mjs";

const ACTIONS = {
  start_game: "start",
  game_move: "move",
  next_game: "next",
  close_game: "close",
};

export function registerGameHandlers(socket, context) {
  for (const [event, action] of Object.entries(ACTIONS)) {
    socket.on(event, request => {
      const room = findRoom(socket, context);
      // 반영된 요청만 두 사람에게 각자 기준의 상태로 알린다.
      if (!room?.game[action](socket.id, request)) return;
      syncRoomTimer(room, context);
      for (const { socketId } of room.participants) {
        context.io.sockets.sockets.get(socketId)?.emit("game_state", room.game.view(socketId));
      }
    });
  }
}
