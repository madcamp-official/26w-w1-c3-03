import { byRank, isTimed } from "../../games/rankingRules.mjs";
import { conflict } from "./client.mjs";
import { accountKey, gameScore, rankingPK, rankingSK } from "./model.mjs";

// 계약은 ../ranking.mjs에 있다.
export function createRanking(db) {
  return {
    async save({ game, owner, name, member, score, now }) {
      const next = db.put(rankingPK(game), rankingSK(owner), gameScore({ name, member, score, createdAt: now }), "attribute_not_exists(PK) OR #s" + (isTimed(game) ? ">" : "<") + ":s");
      next.Put.ExpressionAttributeNames = { "#s": "score" };
      next.Put.ExpressionAttributeValues = { ":s": score };
      // 이미 같거나 더 좋은 기록이 있으면 조건에 걸린다.
      return db.single(next).then(() => true, error => { if (conflict(error)) return false; throw error; });
    },
    async list(game) {
      const scores = await db.query(rankingPK(game), rankingSK(""));
      const profiles = await db.batchGet(scores.filter(({ member }) => member).map(({ name }) => [accountKey(name), "PROFILE"]), "username, isAdmin");
      const admins = new Set(profiles.filter(({ isAdmin }) => isAdmin).map(({ username }) => accountKey(username)));
      return scores.filter(({ member, name }) => !member || !admins.has(accountKey(name)))
        .map(({ SK, name, member, score, createdAt }) => ({ owner: SK.slice(rankingSK("").length), name, member, score, createdAt }))
        .sort(byRank(game));
    },
  };
}
