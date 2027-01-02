import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gamePlayRepository } from "./gamePlays.mjs";

export const DEFAULT_DB_PATH = fileURLToPath(new URL("../data/campfire.sqlite", import.meta.url));
const schema = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");

// 오류 객체나 SQL을 출력하면 메시지·브라우저 ID가 로그에 섞일 수 있다.
function reportError(logger, operation, error) {
  const code = typeof error?.code === "string" && /^[A-Z0-9_]+$/.test(error.code)
    ? error.code : "UNKNOWN";
  logger.error(`[db] ${operation} failed (${code})`);
}

export function createChatStore({ databasePath = DEFAULT_DB_PATH, logger = console, onFailure = () => {} } = {}) {
  let database = null;
  let statements;
  let closed = false;

  try {
    const location = databasePath === ":memory:" ? databasePath : resolve(databasePath);
    if (location !== ":memory:") mkdirSync(dirname(location), { recursive: true });
    database = new DatabaseSync(location);
    database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 250; PRAGMA journal_mode = WAL;");
    database.exec(schema);
    const columns = database.prepare("PRAGMA table_info(rooms)").all();
    if (!columns.some(column => column.name === "message_count")) {
      database.exec("ALTER TABLE rooms ADD COLUMN message_count INTEGER NOT NULL DEFAULT 0");
    }
    statements = {
      room: database.prepare("INSERT INTO rooms (started_at) VALUES (?)"),
      participant: database.prepare(
        "INSERT INTO participants (room_id, client_id_hash, nickname) VALUES (?, ?, ?)",
      ),
      endRoom: database.prepare("UPDATE rooms SET ended_at = ? WHERE id = ? AND ended_at IS NULL"),
      countMessage: database.prepare("UPDATE rooms SET message_count = message_count + 1 WHERE id = ? AND ended_at IS NULL"),
    };
  } catch (error) {
    database?.close();
    database = null;
    onFailure("db", "open", error);
    reportError(logger, "open", error);
  }

  function attempt(operation, action) {
    if (!database || closed) return null;
    try {
      return action();
    } catch (error) {
      onFailure("db", operation, error);
      reportError(logger, operation, error);
      return null;
    }
  }

  return {
    // 내부 점검·테스트용 핸들이다. HTTP나 소켓 API로 노출하지 않는다.
    database,

    saveRoom(room) {
      return attempt("save_room", () => {
        if (room.participants.length !== 2) throw new Error("A room requires two participants");
        database.exec("BEGIN IMMEDIATE");
        try {
          const roomId = statements.room.run(room.startedAt).lastInsertRowid;
          const participantIds = new Map();
          for (const participant of room.participants) {
            const result = statements.participant.run(
              roomId, participant.clientIdHash, participant.nickname,
            );
            participantIds.set(participant.socketId, result.lastInsertRowid);
          }
          database.exec("COMMIT");
          return { roomId, participantIds };
        } catch (error) {
          database.exec("ROLLBACK");
          throw error;
        }
      });
    },

    saveUsage(counters) {
      return attempt("usage", () => {
        const add = database.prepare(`INSERT INTO usage_counts VALUES (?,?,?)
          ON CONFLICT(owner,metric) DO UPDATE SET amount=amount+excluded.amount`);
        database.exec("BEGIN IMMEDIATE");
        try {
          for (const [owner, values] of counters) {
            for (const [metric,n] of Object.entries(values)) add.run(owner,metric,n);
          }
          database.exec("COMMIT");
        } catch (error) {
          database.exec("ROLLBACK");
          throw error;
        }
      });
    },
    countMessage(room) {
      if (!room.databaseRecord) return null;
      return attempt("count_message", () => statements.countMessage.run(room.databaseRecord.roomId));
    },

    countGame(play) {
      return attempt("count_game", () => gamePlayRepository(database).count(play));
    },

    endRoom(room, endedAt) {
      if (!room.databaseRecord) return null;
      return attempt("end_room", () => statements.endRoom.run(endedAt, room.databaseRecord.roomId));
    },

    close() {
      if (!database || closed) return;
      database.close();
      closed = true;
    },
  };
}
