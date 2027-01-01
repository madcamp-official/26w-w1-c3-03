import { useEffect, useState } from "react";
import { socket } from "./socket";
import type { GameState, GameType } from "./types";

// 채팅방 안에서 여는 미니게임. 규칙은 서버가 판단하고, 여기서는 받은 상태를 그대로 보관한다.
export function useGame() {
  const [state, setState] = useState<GameState | null>(null);

  useEffect(() => {
    const reset = () => setState(null); // 이전 방의 게임이 새 방에 남지 않게 한다.
    socket.on("game_state", setState);
    socket.on("matched", reset);
    return () => {
      socket.off("game_state", setState);
      socket.off("matched", reset);
    };
  }, []);

  return {
    state,
    start: (type: GameType) => socket.emit("start_game", { type }),
    move: (value: number) => state && socket.emit("game_move", { id: state.id, value }),
    next: () => state && socket.emit("next_game", { id: state.id }),
    close: () => state && socket.emit("close_game", { id: state.id }),
  };
}
