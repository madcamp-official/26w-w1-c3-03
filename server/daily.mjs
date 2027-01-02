import { createHash, randomBytes, randomInt } from "node:crypto";
import { dailyRepository } from "./db/daily.mjs";
import { dayOf } from "./db/dynamodb/model.mjs";
import { colorMarks, toJamo } from "./games/jamo.mjs";
import { rankingName } from "./games/rankingRules.mjs";
import rules from "./games/rules.json" with { type: "json" };
import { words } from "./games/words.mjs";

const REPEAT = 100; // 이만큼 지난 단어만 다시 낸다.
const COOLDOWN = 700;
const MAX_GUESSES = 100;
const TOP = 100;
const format = new RegExp(rules.word.pattern);

// 그날의 정답은 처음 필요할 때 뽑아 저장한다. 동시에 뽑아도 먼저 저장된 단어를 함께 쓴다.
async function answerOf(repository, day) {
  const saved = await repository.word(day);
  if (saved) return saved;
  const recent = new Set(await repository.recentWords(day, REPEAT));
  const left = words.filter(word => !recent.has(word));
  const pool = left.length ? left : words;
  return repository.saveWord(day, pool[randomInt(pool.length)]);
}

// 한 사람이 하루에 한 번 하는 단어 맞추기. 맞히기 전에는 정답을 보내지 않는다.
// 관리자도 할 수 있지만 랭킹과 평균에는 넣지 않는다.
export async function daily(db, req, res, body, send, fail, username, admin) {
  const repository = dailyRepository(db);
  const now = Date.now(), day = dayOf(now);
  const writing = req.method === "POST";
  const cookie = req.headers.cookie?.match(/(?:^|;\s*)flow_daily=([a-f0-9]{48})(?:;|$)/)?.[1];
  // 쿠키를 저장하지 못하는 브라우저가 몇 번이고 새로 시작하지 않게 한다.
  if (writing && !cookie) return fail(400, "브라우저의 쿠키를 허용한 뒤 다시 열어 주세요.");
  const key = cookie ?? randomBytes(24).toString("hex");
  if (!cookie) {
    const secure = req.socket.encrypted || req.headers["x-forwarded-proto"] === "https";
    res.setHeader("Set-Cookie", `flow_daily=${key}; HttpOnly; Path=/api/auth/daily; SameSite=Lax; Max-Age=31536000${secure ? "; Secure" : ""}`);
  }
  // 채팅 참여자의 브라우저 해시와 이어지지 않도록 이 쿠키만 쓴다.
  const browser = createHash("sha256").update("daily:" + key).digest("hex");
  const find = () => repository.play(day, browser, username);
  let play = await find();
  // 손님으로 맞힌 뒤 로그인하면 그 기록을 계정으로 옮긴다. 이미 계정이 붙은 기록은 옮기지 않는다.
  if (username && play && !play.username && play.solvedAt !== null) {
    await repository.claim(play, username);
    play = await find();
  }

  if (writing && body?.action === "start") {
    if (!play) {
      await answerOf(repository, day);
      await repository.start({ day, browser, username, now });
      play = await find();
    }
  } else if (writing && body?.action === "register") {
    // 손님은 맞힌 뒤에 이름을 정해 등록해야 랭킹에 오른다. 로그인했으면 등록하지 않아도 아이디로 오른다.
    const name = rankingName(body.name);
    if (!name) return fail(400, "이름은 한글, 영문, 숫자로 12자까지 쓸 수 있어요.");
    if (body.day !== day) return fail(409, "날짜가 바뀌어 새 단어가 나왔어요.");
    if (!play || play.solvedAt === null) return fail(409, "오늘의 단어를 먼저 맞혀 주세요.");
    if (username || play.username) return fail(409, "로그인 상태가 바뀌었어요. 기록을 다시 불러올게요.");
    await repository.name(play, name);
    play = await find();
  } else if (writing) {
    if (body?.action !== "guess" || typeof body.text !== "string" || body.text.length !== rules.word.length || !format.test(body.text)) {
      return fail(400, "자모 5개로 만든 글자를 입력해 주세요.");
    }
    if (body.day !== day) return fail(409, "날짜가 바뀌어 새 단어가 나왔어요.");
    if (!play) return fail(409, "오늘의 단어를 먼저 시작해 주세요.");
    if (play.solvedAt === null) {
      // 로그아웃했거나 다른 계정으로 바꾼 뒤 맞힌 기록을 시작한 사람의 아이디로 공개하지 않는다.
      if (play.username && play.username !== username) return fail(403, "이 기록을 시작한 아이디로 로그인해 주세요.");
      if (now - (play.guessedAt ?? 0) < COOLDOWN) return fail(429, "조금만 천천히 입력해 주세요.");
      if (play.guesses.length >= MAX_GUESSES) return fail(400, "오늘의 도전 횟수를 모두 썼어요.");
      // 응답을 못 받아 다시 보낸 답이 도전 횟수에 들어가지 않게, 이미 낸 답은 기록하지 않는다.
      if (!play.guesses.includes(body.text)) {
        const solved = body.text === toJamo(await answerOf(repository, day));
        if (!await repository.guess(play, { username, text: body.text, solved, now })) {
          return fail(409, "다른 화면에서 먼저 입력했어요. 기록을 다시 불러올게요.");
        }
        play = await find();
      }
    }
  }

  const [plays, answer] = await Promise.all([repository.plays(day), play && answerOf(repository, day)]);
  const solved = plays.filter(({ solvedAt }) => solvedAt !== null).map(play => ({ ...play, elapsed: play.solvedAt - play.startedAt }));
  const entries = solved.filter(({ username, name }) => username ?? name).map(({ browser, username, name, solvedAt, elapsed, tries }, i) =>
    ({ rank: i + 1, name: username ?? name, member: !!username, solvedAt, elapsed, tries, ...(browser === play?.browser && { mine: true }) }));
  // 이름을 등록하지 않아 랭킹에 없는 손님도 평균에는 넣는다.
  const mean = key => solved.reduce((sum, play) => sum + play[key], 0) / solved.length;
  const target = play && toJamo(answer);
  return send(200, {
    day, username: username ?? null, admin, total: solved.length,
    average: solved.length ? { tries: mean("tries"), elapsed: mean("elapsed") } : null, ranking: entries.slice(0, TOP),
    play: play ? {
      guesses: play.guesses.map(text => ({ text, marks: colorMarks(text, target) })),
      ...(play.solvedAt !== null && { answer, result: { solvedAt: play.solvedAt, elapsed: play.solvedAt - play.startedAt, tries: play.guesses.length,
        rank: null, ...entries.find(entry => entry.mine),
        ...(!username && !play.username && !play.name && { unnamed: true }) } }),
    } : null,
  });
}
