import rules from "./rules.json" with { type: "json" };
import { categories, DICE, totals } from "./yachtRules.mjs";

// 맞히는 데 걸린 시간(ms)을 겨루는 게임. 짧을수록 좋은 기록이다.
const timedGames = ["baseball", "word"];
export const rankedGames = ["darts", "yacht", ...timedGames];
export const isTimed = game => timedGames.includes(game);

// 좋은 기록부터, 같으면 먼저 올린 순서
export const byRank = game => (a, b) => (isTimed(game) ? a.score - b.score : b.score - a.score) ||
  a.createdAt - b.createdAt || (a.owner < b.owner ? -1 : 1);

// 족보마다 나올 수 있는 점수. 주사위의 모든 경우로 계산한다.
const hands = Array.from({ length: 6 ** DICE }, (_, n) => Array.from({ length: DICE }, (_, i) => Math.floor(n / 6 ** i) % 6 + 1));
const yachtPoints = categories.map(({ points }) => new Set(hands.map(points)));
const dartPoints = new Set([0, ...rules.darts.rings.map(({ score }) => score)]);
const possible = {
  darts: Array(rules.darts.throws * rules.darts.soloRounds).fill(dartPoints),
  yacht: yachtPoints,
};

// 다트는 던진 순서대로, 요트는 족보 순서대로 받은 점수를 합친다. 시간을 겨루는 게임은 걸린 시간 하나만 받는다.
// 나올 수 없는 기록이면 null이다.
export function scoreOf(game, scores) {
  if (isTimed(game)) return Array.isArray(scores) && scores.length === 1 && Number.isSafeInteger(scores[0]) && scores[0] > 0 ? scores[0] : null;
  const allowed = possible[game];
  if (!Array.isArray(scores) || scores.length !== allowed.length || !allowed.every((points, i) => points.has(scores[i]))) return null;
  return game === "yacht" ? totals(scores).total : scores.reduce((sum, score) => sum + score, 0);
}

// 손님이 정한 이름. 보이지 않는 글자로 빈 이름이나 똑같아 보이는 이름을 만들 수 없게 쓸 수 있는 글자를 정해 둔다.
export function rankingName(text) {
  if (typeof text !== "string" || text.length > 100) return null;
  const name = text.normalize("NFC").trim().replace(/\s+/g, " ");
  return new RegExp(rules.ranking.name).test(name) ? name : null;
}
