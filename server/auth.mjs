import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { serveAdmin } from "./admin.mjs";

const derive = promisify(scrypt);
const hash = token => createHash("sha256").update(token).digest("hex");
const lifetime = 7 * 24 * 3600;

async function readCredentials(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) return null;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    return null;
  }
}

export function withAuth(db, fallback, getActivity) {
  const attempts = new Map();
  let resetAt = 0;
  let active = 0;

  return async (req, res) => {
    const path = req.url.split("?")[0];
    if (!path.startsWith("/api/auth/")) return fallback(req, res);
    const action = path.slice("/api/auth/".length);
    function send(status, body) {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    }
    const fail = (status, error) => send(status, { error });
    const admin = action === "admin" || action === "admin/stats";
    if (!admin && !["signup", "login", "me", "logout"].includes(action)) return fail(404, "잘못된 경로예요.");
    if (req.method !== (admin || action === "me" ? "GET" : "POST")) return fail(405, "잘못된 요청 방식이에요.");
    if (req.method === "POST" && !/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")) {
      return fail(415, "JSON 요청이 필요해요.");
    }

    const token = req.headers.cookie?.match(/(?:^|;\s*)flow_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    function setCookie(value, age) {
      const secure = req.socket.encrypted || req.headers["x-forwarded-proto"] === "https";
      res.setHeader("Set-Cookie", `flow_session=${value}; HttpOnly; Path=/api/auth; SameSite=Lax; Max-Age=${age}${secure ? "; Secure" : ""}`);
    }

    try {
      if (!db) throw new Error("Database unavailable");
      if (action === "me" || admin) {
        const session = token && db.prepare(`
          SELECT s.username, a.username IS NOT NULL AS is_admin
          FROM sessions s LEFT JOIN administrators a ON a.username = s.username
          WHERE s.token_hash = ? AND s.expires_at > ?`)
          .get(hash(token), Date.now());
        if (!admin) return send(200, { username: session?.username ?? null, ...(session?.is_admin && { isAdmin: true }) });
        if (!session) return fail(401, "로그인이 필요해요.");
        if (!session.is_admin) return fail(403, "관리자만 접근할 수 있어요.");
        return serveAdmin({ db, req, res, action, send, getActivity });
      }
      if (action === "logout") {
        if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash(token));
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

      if (Date.now() >= resetAt) {
        attempts.clear();
        resetAt = Date.now() + 60000;
      }
      const ip = req.socket.remoteAddress;
      const count = attempts.get(ip) ?? 0;
      if (count >= 30 || active >= 4) return fail(429, "잠시 후 다시 시도해 주세요.");
      attempts.set(ip, count + 1);
      const account = action === "login" && db.prepare("SELECT * FROM accounts WHERE username = ?").get(username);
      const salt = account?.salt ?? randomBytes(16);
      let key;
      active++;
      try {
        key = await derive(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 ** 2 });
      } finally {
        active--;
      }
      if (action === "signup") {
        const result = db.prepare("INSERT INTO accounts (username, salt, password_hash) VALUES (?, ?, ?) ON CONFLICT(username) DO NOTHING")
          .run(username, salt, key);
        if (!result.changes) return fail(409, "이미 사용 중인 아이디예요.");
        return send(201, { username });
      }
      if (!account || !timingSafeEqual(key, account.password_hash)) {
        return fail(401, "아이디 또는 비밀번호가 일치하지 않아요.");
      }
      const next = randomBytes(32).toString("hex");
      db.prepare("DELETE FROM sessions WHERE expires_at <= ? OR token_hash = ?").run(Date.now(), hash(token ?? ""));
      db.prepare("INSERT INTO sessions (token_hash, username, expires_at) VALUES (?, ?, ?)")
        .run(hash(next), account.username, Date.now() + lifetime * 1000);
      setCookie(next, lifetime);
      return send(200, { username: account.username });
    } catch {
      return fail(503, "계정 서비스를 이용할 수 없어요. 잠시 후 다시 시도해 주세요.");
    }
  };
}
