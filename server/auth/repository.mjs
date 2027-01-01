import { AuthError } from "./errors.mjs";

// DB 컬럼 변경은 이 계층에 모으고 서비스·HTTP 응답에는 명시한 필드만 전달한다.
export function createAccountRepository(database) {
  const sql = database && {
    byId: database.prepare("SELECT * FROM users WHERE id = ?"),
    byLoginId: database.prepare("SELECT * FROM users WHERE login_id = ?"),
    insert: database.prepare("INSERT INTO users (login_id, password_hash, created_at) VALUES (?, ?, ?)"),
    login: database.prepare("UPDATE users SET last_login_at = ? WHERE id = ?"),
    session: database.prepare("INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)"),
    remove: database.prepare("DELETE FROM auth_sessions WHERE token_hash = ?"),
    prune: database.prepare("DELETE FROM auth_sessions WHERE expires_at <= ?"),
    resolve: database.prepare(`SELECT users.*, auth_sessions.expires_at AS session_expires_at
      FROM auth_sessions JOIN users ON users.id = auth_sessions.user_id
      WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > ?`),
  };

  function run(action) {
    if (!sql) throw new AuthError(503, "AUTH_UNAVAILABLE");
    return action();
  }

  return {
    findByLoginId: (id) => run(() => sql.byLoginId.get(id)),
    insertUser(id, passwordHash, now) {
      return run(() => {
        try {
          const result = sql.insert.run(id, passwordHash, now);
          return sql.byId.get(result.lastInsertRowid);
        } catch (error) {
          if (error.errcode === 2067) throw new AuthError(409, "ID_ALREADY_EXISTS");
          throw error;
        }
      });
    },
    createSession(userId, hash, createdAt, expiresAt, previousHash) {
      return run(() => {
        database.exec("BEGIN IMMEDIATE");
        try {
          sql.prune.run(createdAt);
          if (previousHash) sql.remove.run(previousHash);
          sql.session.run(hash, userId, createdAt, expiresAt);
          sql.login.run(createdAt, userId);
          const user = sql.byId.get(userId);
          database.exec("COMMIT");
          return user;
        } catch (error) {
          database.exec("ROLLBACK");
          throw error;
        }
      });
    },
    resolveSession: (hash, now) => run(() => sql.resolve.get(hash, now)),
    deleteSession: (hash) => run(() => sql.remove.run(hash)),
  };
}
