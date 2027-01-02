import { isTimed } from "../games/rankingRules.mjs";

// 혼자 하는 게임의 랭킹 저장소. SQLite와 DynamoDB가 같은 동작을 제공한다.
//   save({ game, owner, name, member, score, now })   owner의 기록이 없거나 더 좋은 기록일 때만 저장하고 true
//   list(game)                                       관리자를 뺀 모든 기록. 좋은 순서, 같으면 먼저 올린 순서
// score는 점수이거나 걸린 시간(ms)이다. 점수는 높을수록, 시간은 짧을수록 좋다.
export function rankingRepository(db) {
  if (db?.driver === "dynamodb") return db.ranking;
  return {
    save: ({ game, owner, name, member, score, now }) => db.prepare(`INSERT INTO game_scores(game,owner,name,member,score,created_at)
      VALUES(?,?,?,?,?,?) ON CONFLICT(game,owner) DO UPDATE SET name=excluded.name,score=excluded.score,created_at=excluded.created_at
      WHERE excluded.score${isTimed(game) ? "<" : ">"}score`).run(game, owner, name, Number(member), score, now).changes === 1,
    list: game => db.prepare(`SELECT owner,name,member,score,created_at AS createdAt FROM game_scores
      WHERE game=? AND (member=0 OR name NOT IN (SELECT username FROM administrators))
      ORDER BY score ${isTimed(game) ? "ASC" : "DESC"},created_at,owner`).all(game).map(row => ({ ...row, member: !!row.member })),
  };
}
