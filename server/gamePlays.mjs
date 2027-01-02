import { dayMs, dayOf } from "./db/dynamodb/model.mjs";
import { gamePlayRepository } from "./db/gamePlays.mjs";
import { isPlayedGame } from "./games/playedGames.mjs";

const LIMIT = 120;

// 혼자 하는 게임은 화면에서 진행하므로 판이 시작될 때 화면이 알려 준 것만 센다.
// 꾸며 보내는 것을 완전히 막을 수는 없어 한 주소의 1분 횟수만 제한한다. 대전은 서버가 직접 세므로 여기서 받지 않는다.
export function createSoloPlays(db) {
  const counts = new Map();
  let resetAt = 0;
  return async (ip, body, send, fail) => {
    if (!isPlayedGame("solo", body?.game)) return fail(400, "게임을 확인해 주세요.");
    const now = Date.now();
    if (now >= resetAt) { counts.clear(); resetAt = now + 60000; }
    const count = counts.get(ip) ?? 0;
    if (count >= LIMIT || (!count && counts.size >= 10000)) return fail(429, "잠시 후 다시 시도해 주세요.");
    counts.set(ip, count + 1);
    await gamePlayRepository(db).count({ day: dayOf(now), mode: "solo", game: body.game });
    return send(200, { ok: true });
  };
}

// 관리자 페이지가 5초마다 조회하므로 다른 일별 통계처럼 15초 동안 다시 쓴다.
const recent = new WeakMap();
export async function recentGamePlays(db, now, days) {
  let cache = recent.get(db);
  if (!cache) recent.set(db, cache = new Map());
  const previous = cache.get(days);
  if (previous && previous.day === dayOf(now) && now >= previous.at && now - previous.at < 15000) return previous.plays;
  const plays = await gamePlayRepository(db).list(Array.from({ length: days }, (_, i) => dayOf(now - i * dayMs)));
  cache.set(days, { day: dayOf(now), at: now, plays });
  return plays;
}
