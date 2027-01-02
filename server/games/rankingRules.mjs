import rules from "./rules.json" with { type: "json" };
import { categories, DICE, totals } from "./yachtRules.mjs";

export const rankedGames = ["darts", "yacht"];

// 족보마다 나올 수 있는 점수. 주사위의 모든 경우로 계산한다.
const hands = Array.from({ length: 6 ** DICE }, (_, n) => Array.from({ length: DICE }, (_, i) => Math.floor(n / 6 ** i) % 6 + 1));
const yachtPoints = categories.map(({ points }) => new Set(hands.map(points)));
const dartPoints = new Set([0, ...rules.darts.rings.map(({ score }) => score)]);
const possible = {
  darts: Array(rules.darts.throws * rules.darts.soloRounds).fill(dartPoints),
  yacht: yachtPoints,
};

// 다트는 던진 순서대로, 요트는 족보 순서대로 받은 점수를 합친다. 나올 수 없는 점수면 null이다.
export function scoreOf(game, scores) {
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
