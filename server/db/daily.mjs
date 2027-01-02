// 오늘의 단어 저장소. SQLite와 DynamoDB가 같은 동작을 제공한다.
//   word(day)                       저장한 정답. 없으면 undefined
//   recentWords(day, count)         그 전에 나온 단어
//   saveWord(day, word)             먼저 저장된 정답을 돌려준다.
//   play(day, browser, username)    계정의 기록, 없으면 이 브라우저의 기록
//   start({ day, browser, username, now })   이미 있으면 그대로 둔다.
//   guess(play, { username, text, solved, now })   그사이 다른 추측이 저장됐으면 false
//   claim(play, username)           손님이 맞힌 기록에 계정을 붙인다. 계정의 기록이 이미 있으면 false
//   name(play, name)                손님이 맞힌 기록에 랭킹에 쓸 이름을 붙인다. 이미 이름이 있으면 그대로 둔다.
//   plays(day)                      관리자를 뺀 모든 기록. 먼저 맞힌 순서이고, 못 맞힌 기록은 뒤에 온다.
export function dailyRepository(db) {
  if (db?.driver === "dynamodb") return db.daily;
  const columns = "day,browser,username,started_at AS startedAt,guessed_at AS guessedAt,solved_at AS solvedAt,guesses,name";
  const from = "daily_plays LEFT JOIN daily_names USING (day,browser)";
  // 그사이 같은 계정이 다른 브라우저에서 시작했으면 false
  const attempt = action => {
    try { return action().changes === 1; }
    catch (error) { if (error.errcode === 2067) return false; throw error; }
  };
  const word = day => db.prepare("SELECT word FROM daily_words WHERE day=?").get(day)?.word;
  return {
    word,
    recentWords: (day, count) => db.prepare("SELECT word FROM daily_words WHERE day<? ORDER BY day DESC LIMIT ?").all(day, count).map(row => row.word),
    saveWord(day, next) {
      db.prepare("INSERT INTO daily_words(day,word) VALUES(?,?) ON CONFLICT DO NOTHING").run(day, next);
      return word(day);
    },
    play(day, browser, username) {
      const row = (username && db.prepare(`SELECT ${columns} FROM ${from} WHERE day=? AND username=?`).get(day, username)) ||
        db.prepare(`SELECT ${columns} FROM ${from} WHERE day=? AND browser=?`).get(day, browser);
      return row && { ...row, guesses: JSON.parse(row.guesses) };
    },
    start({ day, browser, username, now }) {
      db.prepare("INSERT INTO daily_plays(day,browser,username,started_at) VALUES(?,?,?,?) ON CONFLICT DO NOTHING").run(day, browser, username, now);
    },
    guess({ day, browser, username: owner, guesses }, { username, text, solved, now }) {
      return attempt(() => db.prepare(`UPDATE daily_plays SET username=?, guesses=?, guessed_at=?, solved_at=?
        WHERE day=? AND browser=? AND guesses=? AND solved_at IS NULL`)
        .run(owner ?? username, JSON.stringify([...guesses, text]), now, solved ? now : null, day, browser, JSON.stringify(guesses)));
    },
    claim: ({ day, browser }, username) => attempt(() => db.prepare(`UPDATE daily_plays SET username=?
      WHERE day=? AND browser=? AND username IS NULL AND solved_at IS NOT NULL`).run(username, day, browser)),
    name: ({ day, browser }, name) => attempt(() => db.prepare(`INSERT INTO daily_names(day,browser,name) SELECT day,browser,? FROM daily_plays
      WHERE day=? AND browser=? AND username IS NULL AND solved_at IS NOT NULL ON CONFLICT DO NOTHING`).run(name, day, browser)),
    plays: day => db.prepare(`SELECT browser,username,name,started_at AS startedAt,solved_at AS solvedAt,json_array_length(guesses) AS tries
      FROM ${from} WHERE day=? AND (username IS NULL OR username NOT IN (SELECT username FROM administrators))
      ORDER BY solved_at IS NULL,solved_at,browser`).all(day),
  };
}
