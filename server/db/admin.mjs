import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { DEFAULT_DB_PATH } from "./store.mjs";

const [, , action, username] = process.argv;
const path = process.env.DB_PATH ?? DEFAULT_DB_PATH;
if (!["grant", "revoke"].includes(action) || !username) {
  console.error("사용법: node server/db/admin.mjs grant|revoke 아이디");
  process.exit(1);
}
if (!existsSync(path)) {
  console.error("DB 파일을 찾을 수 없습니다. DB_PATH를 확인하세요.");
  process.exit(1);
}
const db = new DatabaseSync(path);
try {
  db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000; BEGIN IMMEDIATE");
  const account = db.prepare("SELECT username FROM accounts WHERE username = ?").get(username);
  if (!account) throw new Error("가입된 아이디가 없습니다.");
  const result = db.prepare(action === "grant"
    ? "INSERT INTO administrators (username) VALUES (?) ON CONFLICT DO NOTHING"
    : "DELETE FROM administrators WHERE username = ?").run(account.username);
  if (result.changes) {
    db.prepare("DELETE FROM sessions WHERE username = ?").run(account.username);
    db.prepare("INSERT INTO admin_events(created_at,actor,action,target) VALUES(?,?,?,?)")
      .run(Date.now(), "서버 CLI", action === "grant" ? "grant" : "demote", account.username);
  }
  db.exec("COMMIT");
  console.log(account.username, result.changes ? "관리자 권한 변경 완료. 다시 로그인하세요." : "변경 사항 없음");
} catch (error) {
  if (db.isTransaction) db.exec("ROLLBACK");
  console.error(error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
