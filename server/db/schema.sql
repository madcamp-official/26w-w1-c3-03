BEGIN IMMEDIATE;

CREATE TABLE IF NOT EXISTS client_errors (
  id INTEGER PRIMARY KEY,
  created_at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  retry INTEGER NOT NULL,
  build TEXT,
  browser TEXT NOT NULL,
  line INTEGER NOT NULL,
  column_no INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS album_error_details (
  error_id INTEGER PRIMARY KEY REFERENCES client_errors(id) ON DELETE CASCADE,
  operation TEXT NOT NULL,
  status INTEGER NOT NULL,
  reason TEXT NOT NULL,
  retries INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS client_errors_time ON client_errors(created_at);
CREATE TRIGGER IF NOT EXISTS trim_client_errors AFTER INSERT ON client_errors
BEGIN
  DELETE FROM client_errors WHERE id <= NEW.id - 5000 OR created_at < NEW.created_at - 604800000;
END;
DELETE FROM client_errors WHERE created_at < (unixepoch() - 604800) * 1000;

CREATE TABLE IF NOT EXISTS accounts (
  username TEXT PRIMARY KEY COLLATE NOCASE,
  salt BLOB NOT NULL,
  password_hash BLOB NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS achievement_secrets (
  username TEXT NOT NULL COLLATE NOCASE REFERENCES accounts(username) ON DELETE CASCADE,
  secret TEXT NOT NULL,
  PRIMARY KEY (username, secret)
) STRICT;

CREATE TABLE IF NOT EXISTS achievement_counts (
  username TEXT NOT NULL COLLATE NOCASE REFERENCES accounts(username) ON DELETE CASCADE,
  source TEXT NOT NULL,
  clicks INTEGER NOT NULL,
  wins INTEGER NOT NULL,
  spins INTEGER NOT NULL,
  PRIMARY KEY (username, source)
) STRICT;

CREATE TABLE IF NOT EXISTS cat_album (
  username TEXT NOT NULL COLLATE NOCASE REFERENCES accounts(username) ON DELETE CASCADE,
  cat INTEGER NOT NULL,
  first_met INTEGER NOT NULL,
  encounters INTEGER NOT NULL CHECK (encounters > 0),
  unread INTEGER NOT NULL,
  PRIMARY KEY (username, cat)
) STRICT;

CREATE TABLE IF NOT EXISTS album_encounters (
  username TEXT NOT NULL COLLATE NOCASE REFERENCES accounts(username) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (username, request_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS album_encounters_time ON album_encounters(created_at);

CREATE TABLE IF NOT EXISTS album_imports (
  digest TEXT PRIMARY KEY,
  username TEXT NOT NULL COLLATE NOCASE REFERENCES accounts(username) ON DELETE CASCADE
) STRICT;

CREATE TABLE IF NOT EXISTS administrators (
  username TEXT PRIMARY KEY COLLATE NOCASE REFERENCES accounts(username) ON DELETE CASCADE
) STRICT;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  username TEXT NOT NULL REFERENCES accounts(username) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(username, expires_at);

CREATE TABLE IF NOT EXISTS account_activity (
  username TEXT PRIMARY KEY COLLATE NOCASE REFERENCES accounts(username) ON DELETE CASCADE,
  registered_at INTEGER,
  last_login INTEGER
) STRICT;

CREATE TRIGGER IF NOT EXISTS record_signup AFTER INSERT ON accounts
BEGIN
  INSERT INTO account_activity(username, registered_at) VALUES (NEW.username, unixepoch() * 1000);
END;
CREATE INDEX IF NOT EXISTS activity_registration ON account_activity(registered_at);

CREATE TRIGGER IF NOT EXISTS record_login AFTER INSERT ON sessions
BEGIN
  INSERT INTO account_activity(username, last_login) VALUES (NEW.username, unixepoch() * 1000)
    ON CONFLICT(username) DO UPDATE SET last_login = excluded.last_login;
END;

CREATE TABLE IF NOT EXISTS admin_events (
  id INTEGER PRIMARY KEY,
  created_at INTEGER NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY,
  started_at INTEGER NOT NULL CHECK (started_at >= 0),
  ended_at INTEGER CHECK (ended_at >= started_at)
) STRICT;

CREATE TABLE IF NOT EXISTS participants (
  id INTEGER PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
  client_id_hash TEXT NOT NULL
    CHECK (length(client_id_hash) = 64 AND client_id_hash NOT GLOB '*[^0-9a-f]*'),
  nickname TEXT NOT NULL CHECK (length(nickname) BETWEEN 1 AND 30),
  UNIQUE (room_id, nickname),
  UNIQUE (id, room_id)
) STRICT;

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
  participant_id INTEGER NOT NULL,
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 500 AND length(trim(text)) > 0),
  sent_at INTEGER NOT NULL CHECK (sent_at >= 0),
  FOREIGN KEY (participant_id, room_id)
    REFERENCES participants(id, room_id) ON DELETE RESTRICT
) STRICT;

CREATE INDEX IF NOT EXISTS participants_room_id ON participants(room_id);
CREATE INDEX IF NOT EXISTS participants_client_id_hash ON participants(client_id_hash);
CREATE INDEX IF NOT EXISTS messages_room_id_id ON messages(room_id, id);
CREATE INDEX IF NOT EXISTS messages_sent ON messages(sent_at);
CREATE INDEX IF NOT EXISTS rooms_started ON rooms(started_at);

CREATE TRIGGER IF NOT EXISTS participants_limit_insert
BEFORE INSERT ON participants
WHEN (SELECT count(*) FROM participants WHERE room_id = NEW.room_id) >= 2
BEGIN
  SELECT RAISE(ABORT, 'room already has two participants');
END;

CREATE TRIGGER IF NOT EXISTS participants_limit_move
BEFORE UPDATE OF room_id ON participants
WHEN NEW.room_id != OLD.room_id
  AND (SELECT count(*) FROM participants WHERE room_id = NEW.room_id) >= 2
BEGIN
  SELECT RAISE(ABORT, 'room already has two participants');
END;

CREATE TRIGGER IF NOT EXISTS messages_require_active_room
BEFORE INSERT ON messages
WHEN (SELECT ended_at FROM rooms WHERE id = NEW.room_id) IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'room is closed');
END;

CREATE TABLE IF NOT EXISTS server_events (
  id INTEGER PRIMARY KEY,
  created_at INTEGER NOT NULL,
  area TEXT NOT NULL,
  operation TEXT NOT NULL,
  code TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS trim_server_events AFTER INSERT ON server_events
BEGIN
  DELETE FROM server_events WHERE id <= NEW.id - 100;
END;

CREATE TABLE IF NOT EXISTS usage_counts (
  owner TEXT COLLATE NOCASE NOT NULL,
  metric TEXT NOT NULL,
  amount INTEGER NOT NULL,
  PRIMARY KEY(owner,metric)
) STRICT;
COMMIT;

CREATE TABLE IF NOT EXISTS board_entries (
  id INTEGER PRIMARY KEY,
  parent INTEGER REFERENCES board_entries(id) ON DELETE CASCADE,
  category TEXT,
  title TEXT,
  body TEXT NOT NULL,
  author TEXT NOT NULL,
  cat INTEGER NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS board_parent ON board_entries(parent,id);
CREATE INDEX IF NOT EXISTS board_rate ON board_entries(author,created);
CREATE TABLE IF NOT EXISTS board_reactions (
  entry INTEGER NOT NULL REFERENCES board_entries(id) ON DELETE CASCADE,
  author TEXT NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY(entry,author,emoji)
) WITHOUT ROWID;
-- Preserve replies after the original comment has been removed.
CREATE TABLE IF NOT EXISTS board_reply_targets (
  id INTEGER PRIMARY KEY REFERENCES board_entries(id) ON DELETE CASCADE,
  reply_to INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS board_photos (
  id INTEGER PRIMARY KEY REFERENCES board_entries(id) ON DELETE CASCADE,
  photo TEXT NOT NULL
);
CREATE TEMP TABLE IF NOT EXISTS board_recent (id INTEGER PRIMARY KEY, author TEXT NOT NULL, created INTEGER NOT NULL);

-- 오늘의 단어. 날짜는 한국 시간 기준 YYYY-MM-DD다.
CREATE TABLE IF NOT EXISTS daily_words (
  day TEXT PRIMARY KEY,
  word TEXT NOT NULL
) STRICT;
-- browser는 쿠키의 해시다. 로그인하지 않고 참여하면 username이 비어 있다. guesses는 추측한 자모의 JSON 배열이다.
CREATE TABLE IF NOT EXISTS daily_plays (
  day TEXT NOT NULL,
  browser TEXT NOT NULL,
  username TEXT COLLATE NOCASE REFERENCES accounts(username) ON DELETE SET NULL,
  started_at INTEGER NOT NULL,
  guessed_at INTEGER,
  solved_at INTEGER,
  guesses TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (day, browser)
) STRICT, WITHOUT ROWID;
CREATE UNIQUE INDEX IF NOT EXISTS daily_plays_account ON daily_plays(day, username) WHERE username IS NOT NULL;

-- 혼자 하는 게임의 랭킹. owner는 account:아이디 또는 browser:쿠키의 해시:이름이고 게임마다 최고 기록 하나만 남긴다.
-- score는 다트와 요트는 점수, 숫자야구와 단어 맞추기는 맞히는 데 걸린 시간(ms)이다.
CREATE TABLE IF NOT EXISTS game_scores (
  game TEXT NOT NULL,
  owner TEXT NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE,
  member INTEGER NOT NULL,
  score INTEGER NOT NULL CHECK (score > 0),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (game, owner)
) STRICT, WITHOUT ROWID;
-- 미니게임을 시작한 판 수. 날짜는 한국 시간 기준 YYYY-MM-DD이고 누가 했는지는 저장하지 않는다.
CREATE TABLE IF NOT EXISTS game_plays (
  day TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('duel', 'solo')),
  game TEXT NOT NULL,
  plays INTEGER NOT NULL CHECK (plays > 0),
  PRIMARY KEY (day, mode, game)
) STRICT, WITHOUT ROWID;
-- 로그인하지 않고 맞힌 사람이 오늘의 단어 랭킹에 등록한 이름. 없으면 랭킹에 나오지 않는다.
CREATE TABLE IF NOT EXISTS daily_names (
  day TEXT NOT NULL,
  browser TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (day, browser),
  FOREIGN KEY (day, browser) REFERENCES daily_plays(day, browser) ON DELETE CASCADE
) STRICT, WITHOUT ROWID;
