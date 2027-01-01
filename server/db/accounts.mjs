// HTTP 인증은 이 인터페이스만 사용한다. 기존 SQLite와 DynamoDB의 응답 계약을 공유한다.
export function accountRepository(db) {
  if (db?.driver === "dynamodb") return db.accounts;
  return {
    find: username => db.prepare("SELECT * FROM accounts WHERE username = ?").get(username),
    session: (hash, now) => db.prepare(`SELECT s.username, a.username IS NOT NULL AS is_admin
      FROM sessions s LEFT JOIN administrators a ON a.username=s.username
      WHERE s.token_hash=? AND s.expires_at>?`).get(hash, now),
    owner: (hash, now) => db.prepare("SELECT username FROM sessions WHERE token_hash=? AND expires_at>?").get(hash, now)?.username ?? null,
    signup: (username, salt, key) => db.prepare("INSERT INTO accounts (username,salt,password_hash) VALUES (?,?,?) ON CONFLICT(username) DO NOTHING").run(username,salt,key),
    member: username => db.prepare("SELECT username FROM accounts WHERE username=? AND username NOT IN (SELECT username FROM administrators)").get(username),
    logout: hash => db.prepare("DELETE FROM sessions WHERE token_hash=?").run(hash),
    login(account, key, hash, expiresAt, previousHash, now) {
      db.exec("BEGIN IMMEDIATE");
      try {
        if (!db.prepare("SELECT 1 FROM accounts WHERE username=? AND password_hash=?").get(account.username,key)) {
          db.exec("ROLLBACK");
          return false;
        }
        db.prepare("DELETE FROM sessions WHERE expires_at<=? OR token_hash=?").run(now,previousHash);
        db.prepare("INSERT INTO sessions(token_hash,username,expires_at) VALUES(?,?,?)").run(hash,account.username,expiresAt);
        db.exec("COMMIT");
        return true;
      } catch (error) { if (db.isTransaction) db.exec("ROLLBACK"); throw error; }
    },
  };
}
