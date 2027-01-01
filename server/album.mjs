import { createHash } from "node:crypto";
import catalog from "./catalog.json" with { type: "json" };

export function syncAlbum(db, username, { action, cat, guest, requestId }, session) {
  if (db?.driver === "dynamodb") return db.syncAlbum(username, { action, cat, guest, requestId }, session);
  const size = catalog.cats.length;
  const add = db.prepare(`
    INSERT INTO cat_album (username, cat, first_met, encounters, unread) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(username, cat) DO UPDATE SET
      first_met = min(first_met, excluded.first_met),
      encounters = encounters + excluded.encounters
  `);
  if (action === "load") {
    if (!Array.isArray(guest) || guest.length !== size) return null;
    const rows = [];
    for (const [index, entry] of guest.entries()) {
      if (entry === null) continue;
      if (!Number.isSafeInteger(entry.first) || entry.first < 0 || entry.first > 8640000000000000 ||
          !Number.isSafeInteger(entry.count) || entry.count < 1 || entry.count > 2147483647) return null;
      rows.push([index, entry.first, entry.count, Number(entry.unread === true)]);
    }
    if (rows.length) {
      // The browser may retry after a lost response or from another tab.
      const digest = createHash("sha256")
        .update(JSON.stringify([username, rows.map(row => row.slice(0, 3))])).digest("hex");
      db.exec("BEGIN IMMEDIATE");
      try {
        const imported = db.prepare("INSERT OR IGNORE INTO album_imports VALUES (?, ?)").run(digest, username);
        if (imported.changes) for (const row of rows) add.run(username, ...row);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  } else {
    if (!Number.isInteger(cat) || cat < 0 || cat >= size) return null;
    if (action === "meet" && requestId !== undefined) {
      if (typeof requestId !== "string" || !/^[0-9a-f]{32}$/.test(requestId)) return null;
      const now = Date.now();
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("DELETE FROM album_encounters WHERE created_at < ?").run(now - 7 * 86400000);
        const first = db.prepare("INSERT INTO album_encounters VALUES (?, ?, ?) ON CONFLICT DO NOTHING")
          .run(username, requestId, now);
        if (first.changes) add.run(username, cat, now, 1, 1);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    } else if (action === "meet") {
      // Older clients send one request without retrying.
      add.run(username, cat, Date.now(), 1, 1);
    } else if (action === "read") {
      db.prepare("UPDATE cat_album SET unread = 0 WHERE username = ? AND cat = ?").run(username, cat);
    } else return null;
  }
  const entries = Array(size).fill(null);
  for (const row of db.prepare("SELECT * FROM cat_album WHERE username = ?").all(username)) {
    entries[row.cat] = { first: row.first_met, count: row.encounters, unread: !!row.unread };
  }
  return entries;
}
