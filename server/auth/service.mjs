import { createHash, randomBytes } from "node:crypto";
import { createAccountRepository } from "./repository.mjs";
import { AuthError } from "./errors.mjs";
import { hashPassword, verifyPassword, DUMMY_PASSWORD_HASH } from "./passwords.mjs";
import { ID_PATTERN, MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH, SESSION_TTL_MS } from "./config.mjs";

export const hashSessionToken = (token) => createHash("sha256").update(token).digest("hex");

function credentials(body, signup) {
  if (!body || typeof body !== "object" || Array.isArray(body)
      || typeof body.id !== "string" || typeof body.pwd !== "string") {
    throw new AuthError(400, "INVALID_CREDENTIALS_FORMAT");
  }
  const id = body.id.trim().toLowerCase();
  if (!ID_PATTERN.test(id)) throw new AuthError(400, "INVALID_ID");
  // 비밀번호는 trim/소문자 변환을 하지 않는다.
  const length = Array.from(body.pwd).length;
  if (length < (signup ? MIN_PASSWORD_LENGTH : 1) || length > MAX_PASSWORD_LENGTH) {
    throw new AuthError(400, "INVALID_PASSWORD_LENGTH");
  }
  return { id, pwd: body.pwd };
}

function publicUser(user) {
  return { userId: user.id, id: user.login_id, createdAt: user.created_at, lastLoginAt: user.last_login_at };
}

export function createAuthService(database, { now = Date.now, sessionTtlMs = SESSION_TTL_MS } = {}) {
  const repository = createAccountRepository(database);
  return {
    async signup(body) {
      const { id, pwd } = credentials(body, true);
      if (repository.findByLoginId(id)) throw new AuthError(409, "ID_ALREADY_EXISTS");
      const passwordHash = await hashPassword(pwd);
      return publicUser(repository.insertUser(id, passwordHash, now()));
    },
    async login(body, previousToken) {
      const { id, pwd } = credentials(body, false);
      const user = repository.findByLoginId(id);
      const matches = await verifyPassword(pwd, user?.password_hash ?? DUMMY_PASSWORD_HASH);
      if (!user || !matches) throw new AuthError(401, "INVALID_CREDENTIALS");
      const token = randomBytes(32).toString("base64url");
      const timestamp = now();
      const expiresAt = timestamp + sessionTtlMs;
      const updated = repository.createSession(user.id, hashSessionToken(token), timestamp, expiresAt,
        previousToken ? hashSessionToken(previousToken) : null);
      return { user: publicUser(updated), token, expiresAt };
    },
    getSession(token) {
      if (!token) return null;
      const row = repository.resolveSession(hashSessionToken(token), now());
      return row ? { user: publicUser(row), expiresAt: row.session_expires_at } : null;
    },
    logout(token) {
      if (token) repository.deleteSession(hashSessionToken(token));
    },
  };
}
