BEGIN IMMEDIATE;

CREATE TABLE IF NOT EXISTS accounts (
  username TEXT PRIMARY KEY COLLATE NOCASE,
  salt BLOB NOT NULL,
  password_hash BLOB NOT NULL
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

COMMIT;
