import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { clientAddress, createHealth } from "./health.mjs";
import { serveAdmin, updateAdmin } from "./admin.mjs";
import { syncAlbum } from "./album.mjs";
import { syncAchievements } from "./achievements.mjs";
import { createErrorCollector } from "./clientErrors.mjs";
import { accountRepository } from "./db/accounts.mjs";
import { community } from "./community.mjs";
import { daily } from "./daily.mjs";
import { ranking } from "./ranking.mjs";
import { createSoloPlays } from "./gamePlays.mjs";
import { words } from "./games/words.mjs";

const derive = promisify(scrypt);
const hash = token => createHash("sha256").update(token).digest("hex");
const lifetime = 7 * 24 * 3600;
const passwordKey = (password, salt) => derive(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 ** 2 });

async function readCredentials(req, limit = 4096) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    return null;
  }
}

// 대기열에 등록한 로그인 세션의 주인을 찾는다. 끝난 세션이면 null, DB를 쓸 수 없으면 undefined다.
export function sessionOwner(db, sessionId) {
  if (db?.driver === "dynamodb") return db.accounts.owner(sessionId, Date.now());
  try {
    return db.prepare("SELECT username FROM sessions WHERE token_hash = ? AND expires_at > ?")
      .get(sessionId, Date.now())?.username ?? null;
  } catch { return undefined; }
}

export function withAuth(db, fallback, getActivity, health = createHealth(), onSessionsEnded = () => {}, onBoardPost) {
  const accounts = accountRepository(db);
  health.attach(db);
  const collect = createErrorCollector(db, health.record);
  const attempts = new Map();
  const countSoloPlay = createSoloPlays(db);
  let resetAt = 0;
  let active = 0;

  return async (req, res) => {
    const path = req.url.split("?")[0];
    if (path === "/healthz" && req.method === "GET") {
      const ok = await health.ready();
      return send(ok ? 200 : 503, { ok });
    }
    if (path === "/api/client-errors") return collect(req, res);
    if (!path.startsWith("/api/auth/")) {
      try { return await fallback(req, res); }
      catch (error) {
        health.record("server", "static", error);
        if (res.headersSent) return res.destroy();
        return send(500, { ok: false });
      }
    }
    const action = path.slice("/api/auth/".length);
    function send(status, body) {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    }
    const fail = (status, error) => send(status, { error });
    const token = req.headers.cookie?.match(/(?:^|;\s*)flow_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    // 혼자 하는 단어 맞추기의 정답. 판정은 화면이 하며 오늘의 단어와는 관계없다.
    if (action === "word") {
      return req.method === "GET" ? send(200, { word: words[randomInt(words.length)] }) : fail(405, "잘못된 요청 방식이에요.");
    }
    if (action === "daily" || action === "ranking") {
      if (!["GET", "POST"].includes(req.method)) return fail(405, "잘못된 요청 방식이에요.");
      if (req.method === "POST" && !/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")) return fail(415, "JSON 요청이 필요해요.");
      try {
        const body = req.method === "POST" ? await readCredentials(req) : null;
        const session = token ? await accounts.session(hash(token), Date.now()) : null;
        return await (action === "daily" ? daily : ranking)(db, req, res, body, send, fail, session?.username ?? null, !!session?.is_admin);
      } catch (error) {
        health.record("db", action, error);
        return fail(503, "잠시 후 다시 시도해 주세요.");
      }
    }
    if (action === "plays") {
      if (req.method !== "POST") return fail(405, "잘못된 요청 방식이에요.");
      if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")) return fail(415, "JSON 요청이 필요해요.");
      try { return await countSoloPlay(clientAddress(req).ip, await readCredentials(req), send, fail); }
      catch (error) {
        health.record("db", "plays", error);
        return fail(503, "잠시 후 다시 시도해 주세요.");
      }
    }
    if(action==="board") {
      if(!["GET","POST"].includes(req.method))return fail(405,"잘못된 요청 방식이에요.");
      if(req.method==="POST"&&!/^application\/json(?:;|$)/i.test(req.headers["content-type"]??""))return fail(415,"JSON 요청이 필요해요.");
      try{
        const body=req.method==="POST"?await readCredentials(req, 384 * 1024):null;
        const session=token?await accounts.session(hash(token),Date.now()):null;
        return await community(db,req,res,body,send,fail,onBoardPost,session);
      }
      catch(error){health.record("db","board",error);return fail(503,"잠시 후 다시 시도해 주세요.");}
    }
    const write = ["admin/revoke", "admin/password"].includes(action);
    const admin = write || ["admin", "admin/stats", "admin/dashboard"].includes(action);
    if (!admin && !["signup", "login", "me", "logout", "album"].includes(action)) return fail(404, "잘못된 경로예요.");
    if (req.method !== ((admin && !write) || action === "me" ? "GET" : "POST")) return fail(405, "잘못된 요청 방식이에요.");
    if (req.method === "POST" && !/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")) {
      return fail(415, "JSON 요청이 필요해요.");
    }

    function setCookie(value, age) {
      const secure = req.socket.encrypted || req.headers["x-forwarded-proto"] === "https";
      res.setHeader("Set-Cookie", `flow_session=${value}; HttpOnly; Path=/api/auth; SameSite=Lax; Max-Age=${age}${secure ? "; Secure" : ""}`);
    }

    try {
      if (!db) throw new Error("Database unavailable");
      if (action === "me" || action === "album" || admin) {
        if (write && (req.headers["x-flow-admin"] !== "1" ||
            (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin"))) {
          return fail(403, "관리자 페이지에서 요청해 주세요.");
        }
        const body = write || action === "album" ? await readCredentials(req) : null;
        const getSession = () => token ? accounts.session(hash(token), Date.now()) : null;
        const session = await getSession();
        if (action === "album") {
          if (!session) return fail(401, "로그인이 필요해요.");
          if (body?.owner !== session.username) return fail(409, "로그인 계정이 변경됐어요.");
          if (body.action === "achievements") {
            const counts = await syncAchievements(db, session.username, body.progress, session);
            if (!counts) return fail(400, "업적 정보를 확인해 주세요.");
            return send(200, counts);
          }
          const entries = await syncAlbum(db, session.username, body, session);
          if (!entries) return fail(400, "도감 정보를 확인해 주세요.");
          return send(200, { entries });
        }
        if (!admin) return send(200, { username: session?.username ?? null,
          // 쿠키의 토큰이 아닌 해시라서 이 값으로는 로그인할 수 없다. 대기열 등록에만 쓴다.
          ...(session && { sessionId: hash(token) }), ...(session?.is_admin && { isAdmin: true }) });
        if (!session) return fail(401, "로그인이 필요해요.");
        if (!session.is_admin) return fail(403, "관리자만 접근할 수 있어요.");
        const actor = session.username;
        if (!write) return await serveAdmin({ db, req, res, action, send, getActivity, actor, health });
        if (action === "admin/revoke") {
          if (typeof body?.username !== "string") return fail(400, "회원 아이디가 필요합니다.");
          const member = await accounts.member(body.username);
          if (!member) return fail(403, "일반 회원의 세션만 종료할 수 있습니다.");
          const result = await updateAdmin(db, actor, "revoke", member.username, undefined, undefined, session);
          onSessionsEnded(member.username);
          return send(200, result);
        }
        const { current, next } = body ?? {};
        if (typeof current !== "string" || current.length > 128 || typeof next !== "string" ||
            next.length < 12 || next.length > 128 || !next.trim() || next === current) {
          return fail(400, "기존과 다른 12~128자 비밀번호를 입력하세요.");
        }
        if (!allowAttempt()) return fail(429, "잠시 후 다시 시도하세요.");
        const account = await accounts.find(actor);
        active++;
        try {
          if (!timingSafeEqual(await passwordKey(current, account.salt), account.password_hash)) {
            return fail(400, "현재 비밀번호가 일치하지 않습니다.");
          }
          const salt = randomBytes(16);
          const key = await passwordKey(next, salt);
          if (!(await getSession())?.is_admin) return fail(401, "다시 로그인해 주세요.");
          const result = await updateAdmin(db, actor, "password", actor, salt, key, session);
          onSessionsEnded(actor);
          setCookie("", 0);
          return send(200, result);
        } finally {
          active--;
        }
      }
      if (action === "logout") {
        if (token) {
          const id = hash(token);
          await accounts.logout(id);
          onSessionsEnded(undefined, id);
        }
        setCookie("", 0);
        return send(200, { username: null });
      }

      const { username, password } = await readCredentials(req) ?? {};
      if (typeof username !== "string" || !/^[a-zA-Z0-9_]{4,20}$/.test(username)) {
        return fail(400, "아이디는 영문, 숫자, 밑줄(_) 4~20자로 입력해 주세요.");
      }
      // 기존 계정은 가입 당시의 긴 비밀번호로 계속 로그인할 수 있다.
      const maxLength = action === "signup" ? 20 : 128;
      if (typeof password !== "string" || password.length < 8 || password.length > maxLength) {
        return fail(400, `비밀번호는 8~${maxLength}자로 입력해 주세요.`);
      }

      function allowAttempt() {
        if (Date.now() >= resetAt) {
          attempts.clear();
          resetAt = Date.now() + 60000;
        }
        const { ip } = clientAddress(req);
        const count = attempts.get(ip) ?? 0;
        if (count >= 30 || active >= 4 || (!count && attempts.size >= 10000)) return false;
        attempts.set(ip, count + 1);
        return true;
      }
      if (!allowAttempt()) return fail(429, "잠시 후 다시 시도해 주세요.");
      const account = action === "login" && await accounts.find(username);
      const salt = account?.salt ?? randomBytes(16);
      let key;
      active++;
      try {
        key = await passwordKey(password, salt);
      } finally {
        active--;
      }
      if (action === "signup") {
        const result = await accounts.signup(username, salt, key);
        if (!result.changes) return fail(409, "이미 사용 중인 아이디예요.");
        return send(201, { username });
      }
      if (!account || !timingSafeEqual(key, account.password_hash)) {
        return fail(401, "아이디 또는 비밀번호가 일치하지 않아요.");
      }
      const next = randomBytes(32).toString("hex");
      if (!await accounts.login(account, key, hash(next), Date.now() + lifetime * 1000, hash(token ?? ""), Date.now())) {
        return fail(401, "비밀번호가 변경됐어요. 다시 로그인해 주세요.");
      }
      setCookie(next, lifetime);
      return send(200, { username: account.username });
    } catch (error) {
      health.record(!db || error?.code?.includes("SQLITE") ? "db" : "server", action, error);
      return fail(503, "계정 서비스를 이용할 수 없어요. 잠시 후 다시 시도해 주세요.");
    }
  };
}
