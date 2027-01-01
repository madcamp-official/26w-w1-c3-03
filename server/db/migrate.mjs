import { readdirSync, readFileSync } from "node:fs";

// 이미 적용한 SQL은 수정하지 않고, 다음 번호의 파일을 추가한다.
export function migrateDatabase(database) {
  database.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at INTEGER NOT NULL
  ) STRICT`);
  const directory = new URL("./migrations/", import.meta.url);
  const files = readdirSync(directory).filter((name) => /^\d{3}_[a-z0-9_]+\.sql$/.test(name)).sort();
  const applied = database.prepare("SELECT name FROM schema_migrations WHERE version = ?");
  const record = database.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)");
  for (const name of files) {
    const version = Number(name.slice(0, 3));
    database.exec("BEGIN IMMEDIATE");
    try {
      const previous = applied.get(version);
      if (previous && previous.name !== name) throw new Error("Migration version already exists");
      if (!previous) {
        database.exec(readFileSync(new URL(name, directory), "utf8"));
        record.run(version, name, Date.now());
      }
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }
}
