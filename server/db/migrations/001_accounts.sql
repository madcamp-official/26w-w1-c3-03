CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  login_id TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(login_id) BETWEEN 3 AND 30),
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  last_login_at INTEGER CHECK (last_login_at >= created_at)
) STRICT;

CREATE TABLE auth_sessions (
  token_hash TEXT PRIMARY KEY CHECK (length(token_hash) = 64),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at)
) STRICT;

CREATE INDEX auth_sessions_user_id ON auth_sessions(user_id);
CREATE INDEX auth_sessions_expires_at ON auth_sessions(expires_at);

-- 과거 익명 대화는 NULL로 유지한다. 로그인한 연결의 새 대화부터 연결한다.
ALTER TABLE participants ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE RESTRICT;
CREATE INDEX participants_user_id ON participants(user_id);
