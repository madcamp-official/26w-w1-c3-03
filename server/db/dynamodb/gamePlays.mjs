import { playedGames } from "../../games/playedGames.mjs";
import { gamePlaysPK, gamePlaysSK } from "./model.mjs";

const kinds = Object.entries(playedGames).flatMap(([mode, games]) => games.map(game => gamePlaysSK(mode, game)));

// 계약은 ../gamePlays.mjs에 있다.
export function createGamePlays(db) {
  return {
    count: ({ day, mode, game }) => db.single(db.update(gamePlaysPK(day), gamePlaysSK(mode, game),
      "SET entityType=:entity, schemaVersion=:schema, #m=:m, #g=:g ADD #n :one",
      { ":entity": "GAME_PLAY", ":schema": 1, ":m": mode, ":g": game, ":one": 1 }, "", { "#m": "mode", "#g": "game", "#n": "plays" })),
    async list(days) {
      const rows = await db.batchGet(days.flatMap(day => kinds.map(kind => [gamePlaysPK(day), kind])));
      return rows.map(({ PK, mode, game, plays }) => ({ day: PK.slice(-10), mode, game, plays }));
    },
  };
}
