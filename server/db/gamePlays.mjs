// 미니게임을 몇 판 했는지 센다. 누가 했는지는 저장하지 않는다. SQLite와 DynamoDB가 같은 동작을 제공한다.
//   count({ day, mode, game })   그날 그 게임의 판 수를 1 늘린다. day는 한국 시간 YYYY-MM-DD다.
//   list(days)                   days에 든 날짜의 { day, mode, game, plays }. 순서는 정하지 않는다.
export function gamePlayRepository(db) {
  if (db?.driver === "dynamodb") return db.gamePlays;
  return {
    count: ({ day, mode, game }) => db.prepare(`INSERT INTO game_plays(day,mode,game,plays) VALUES(?,?,?,1)
      ON CONFLICT(day,mode,game) DO UPDATE SET plays=plays+1`).run(day, mode, game),
    list: days => db.prepare("SELECT day,mode,game,plays FROM game_plays WHERE day IN (SELECT value FROM json_each(?))")
      .all(JSON.stringify(days)).map(row => ({ ...row })),
  };
}
