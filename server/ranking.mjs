import { createHash, randomBytes } from "node:crypto";
import { rankingRepository } from "./db/ranking.mjs";
import { rankedGames, rankingName, scoreOf } from "./games/rankingRules.mjs";

const TOP = 100;
const hash = value => createHash("sha256").update(value).digest("hex");

// 혼자 하는 다트, 요트 다이스, 숫자야구, 단어 맞추기의 랭킹. 게임은 화면에서 진행하므로 서버는 나올 수 있는 기록인지만 확인한다.
// 로그인했으면 아이디로, 아니면 직접 정한 이름으로 올린다. 관리자는 랭킹에 넣지 않는다.
export async function ranking(db, req, res, body, send, fail, username, admin) {
  const writing = req.method === "POST";
  const game = writing ? body?.game : new URLSearchParams(req.url.split("?")[1]).get("game");
  if (!rankedGames.includes(game)) return fail(400, "게임을 확인해 주세요.");

  const cookie = req.headers.cookie?.match(/(?:^|;\s*)flow_ranking=([a-f0-9]{48})(?:;|$)/)?.[1];
  if (writing && !username && !cookie) return fail(400, "브라우저의 쿠키를 허용한 뒤 다시 열어 주세요.");
  const key = cookie ?? randomBytes(24).toString("hex");
  if (!cookie) {
    const secure = req.socket.encrypted || req.headers["x-forwarded-proto"] === "https";
    res.setHeader("Set-Cookie", `flow_ranking=${key}; HttpOnly; Path=/api/auth/ranking; SameSite=Lax; Max-Age=31536000${secure ? "; Secure" : ""}`);
  }
  // 채팅 참여자의 브라우저 해시와 이어지지 않도록 이 쿠키만 쓴다.
  const browser = "browser:" + hash("ranking:" + key) + ":";
  const account = username && "account:" + username.toLowerCase();

  const repository = rankingRepository(db);
  let owner, saved;
  if (writing) {
    // 화면이 알던 로그인 상태와 다르면 본인이 모르는 사이에 아이디가 공개될 수 있다.
    if ((body.name === undefined) !== !!username) return fail(409, "로그인 상태가 바뀌었어요. 확인한 뒤 다시 등록해 주세요.");
    if (admin) return fail(403, "관리자는 랭킹에 등록할 수 없어요.");
    const name = username ?? rankingName(body.name);
    if (!name) return fail(400, "이름은 한글, 영문, 숫자로 12자까지 쓸 수 있어요.");
    const score = scoreOf(game, body.scores);
    if (!score) return fail(400, "등록할 수 없는 기록이에요.");
    // 한 기기를 여럿이 써도 각자 올릴 수 있게 손님은 브라우저와 이름으로 구분한다.
    owner = account ?? browser + name.toLowerCase();
    saved = await repository.save({ game, owner, name, member: !!username, score, now: Date.now() });
  }

  const entries = (await repository.list(game)).map(({ owner: by, name, member, score, createdAt }, i) => ({
    rank: i + 1, name, member, score, createdAt, ...((account ? by === account : by.startsWith(browser)) && { mine: true }), by }));
  const open = ({ by, ...entry }) => entry;
  const registered = owner && entries.find(({ by }) => by === owner);
  return send(200, {
    username: username ?? null, admin, total: entries.length,
    // 100등 밖이어도 내 기록은 보낸다.
    ranking: entries.filter(({ rank, mine }) => rank <= TOP || mine).map(open),
    ...(registered && { result: { ...open(registered), saved } }),
  });
}
