import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import catalog from "../catalog.json" with { type: "json" };
import { secretIds } from "../achievements.mjs";
import { boardEmojis, boardGroups, boardReactionLimit } from "../community.mjs";
import { migrationPlan } from "../db/dynamodb/migrate.mjs";
import { migrationFixture } from "./migration-fixture.mjs";

export const rules = { boardEmojis, boardGroups, boardReactionLimit, secretIds, catCount: catalog.cats.length };
export const privateChat = "private message must not be read or migrated";

export function splitMigrationFixture(now = Date.now()) {
  const directory = mkdtempSync(join(tmpdir(), "flowcat-split-migrate-"));
  const path = join(directory, "legacy.sqlite");
  let fixture;
  try {
    fixture = migrationFixture(path, now);
    const db = fixture.store.database;
    db.prepare("INSERT INTO board_photos VALUES (?,?)").run(1, "data:image/jpeg;base64,dGVzdA==");
    for (const id of [22, 23]) {
      db.prepare("INSERT INTO board_entries VALUES(?,1,NULL,NULL,'reply',?,0,?)").run(id, fixture.boardAuthor, now - 110000);
      // Target 3 was removed before the backup; the stored reply still has to survive.
      db.prepare("INSERT INTO board_reply_targets VALUES(?,?)").run(id, id === 22 ? 2 : 3);
    }
    fixture.store.close();
    const input = migrationPlan(path, { now, preserveSessions: true });
    const all = input.items.map(({ pk, sk, item }) => ({ ...item, PK: pk, SK: sk }));
    // Split storage does not support game rankings yet. The plan must refuse them; see split-migration.test.mjs.
    const scores = all.filter(row => row.entityType === "GAME_SCORE");
    const rows = all.filter(row => row.entityType !== "GAME_SCORE");
    const room = rows.find(row => row.entityType === "ROOM" && row.legacyId === 1);
    // Production stores message rows, whereas the newer SQLite converter stores a room count.
    delete room.messageCount;
    const people = rows.filter(row => row.entityType === "PARTICIPANT" && row.PK === room.PK);
    for (const [i, person] of people.entries()) rows.push({ PK: room.PK, SK: "MESSAGE#" + (i + 1),
      entityType: "MESSAGE", participantId: person.participantId, sentAt: now - 4000 + i, text: privateChat });
    rows.push({ PK: "SYSTEM", SK: "SCHEMA", entityType: "SYSTEM", schemaVersion: 1, boardVersion: 1 });
    for (const row of rows) {
      if (["ACCOUNT", "MEMBER", "SESSION", "SESSION_REF"].includes(row.entityType)) row.authVersion = 3;
      if (row.entityType === "ACCOUNT") { row.passwordVersion = 5; row.sessionSetVersion = 7; }
    }
    return { rows, scores, now, room, hash: fixture.hash, salt: fixture.salt, passwordHash: fixture.passwordHash };
  } finally {
    fixture?.store.close();
    rmSync(directory, { recursive: true, force: true });
  }
}
