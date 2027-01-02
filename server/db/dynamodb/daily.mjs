import { conflict } from "./client.mjs";
import { accountKey, dailyAccountSK, dailyPK, dailyPlay, dailyPlaySK, dailyWords } from "./model.mjs";

// 계약은 ../daily.mjs에 있다. 계정으로 찾을 수 있게 아이디마다 브라우저를 가리키는 항목을 함께 둔다.
export function createDaily(db) {
  const word = async day => (await db.get(dailyWords, day))?.word;
  const link = (day, username, browser) =>
    db.put(dailyPK(day), dailyAccountSK(username), { entityType: "DAILY_ACCOUNT", browser });
  // 조건에 걸리면 이미 있거나 그사이 바뀐 것이다.
  const attempt = action => action().then(() => true, error => { if (conflict(error)) return false; throw error; });
  // 읽은 뒤 바뀌지 않았을 때만 저장한다. 계정이 새로 붙으면 역참조도 함께 만든다.
  function save(play, changes) {
    const { day, browser, version } = play;
    const username = play.username ?? changes.username;
    const next = db.put(dailyPK(day), dailyPlaySK(browser), dailyPlay({ ...play, ...changes, username, version: version + 1 }), "#v=:v");
    next.Put.ExpressionAttributeNames = { "#v": "version" };
    next.Put.ExpressionAttributeValues = { ":v": version };
    return attempt(() => db.transact([next, ...(!play.username && username ? [link(day, username, browser)] : [])]));
  }
  return {
    word,
    recentWords: async (day, count) => (await db.range(dailyWords, "0", day, count + 1, true))
      .filter(item => item.SK !== day).slice(0, count).map(item => item.word),
    async saveWord(day, next) {
      await attempt(() => db.single(db.put(dailyWords, day, { entityType: "DAILY_WORD", word: next })));
      return word(day);
    },
    async play(day, browser, username) {
      const account = username && await db.get(dailyPK(day), dailyAccountSK(username));
      return db.get(dailyPK(day), dailyPlaySK(account ? account.browser : browser));
    },
    async start({ day, browser, username, now }) {
      await attempt(() => db.transact([
        db.put(dailyPK(day), dailyPlaySK(browser), dailyPlay({ day, browser, username, startedAt: now })),
        ...(username ? [link(day, username, browser)] : []),
      ]));
    },
    guess: (play, { username, text, solved, now }) =>
      save(play, { username, guesses: [...play.guesses, text], guessedAt: now, solvedAt: solved ? now : null }),
    claim: async (play, username) => !play.username && play.solvedAt !== null && save(play, { username }),
    name: async (play, name) => !play.username && !play.name && play.solvedAt !== null && save(play, { name }),
    async plays(day) {
      const plays = await db.query(dailyPK(day), dailyPlaySK(""));
      const profiles = await db.batchGet(plays.filter(play => play.username).map(play => [accountKey(play.username), "PROFILE"]),
        "username, isAdmin");
      const admins = new Set(profiles.filter(profile => profile.isAdmin).map(profile => accountKey(profile.username)));
      return plays.filter(play => !play.username || !admins.has(accountKey(play.username)))
        .sort((a, b) => (a.solvedAt ?? Infinity) - (b.solvedAt ?? Infinity) || (a.browser < b.browser ? -1 : 1))
        .map(({ guesses, ...play }) => ({ ...play, tries: guesses.length }));
    },
  };
}
