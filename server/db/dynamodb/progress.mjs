import { createHash } from "node:crypto";
import catalog from "../../catalog.json" with { type: "json" };
import { publicTitle, secretIds } from "../../achievements.mjs";
import { accountKey, dayMs, ttl, retry } from "./client.mjs";

function cas(db, pk, sk, item, previous) {
  const op = db.put(pk, sk, { ...item, version: (previous?.version ?? 0) + 1 }, previous ? "#v=:v" : "attribute_not_exists(PK)");
  if (previous) { op.Put.ExpressionAttributeNames = { "#v": "version" }; op.Put.ExpressionAttributeValues = { ":v": previous.version }; }
  return op;
}
export function createProgress(db) {
  const size = catalog.cats.length;
  const entries = album => Array.from({ length: size }, (_, index) => album?.cats?.[index] ?? null);
  async function syncAlbum(username, { action, cat, guest, requestId }, session) {
    const pk = accountKey(username), now = Date.now();
    let rows, digest;
    if (action === "load") {
      if (!Array.isArray(guest) || guest.length !== size) return null;
      rows = [];
      for (const [index, value] of guest.entries()) {
        if (value === null) continue;
        if (!Number.isSafeInteger(value?.first) || value.first < 0 || value.first > 8640000000000000 ||
          !Number.isSafeInteger(value.count) || value.count < 1 || value.count > 2147483647) return null;
        rows.push([index, value.first, value.count, Number(value.unread === true)]);
      }
      if (rows.length) digest = createHash("sha256").update(JSON.stringify([username, rows.map(row => row.slice(0, 3))])).digest("hex");
    } else {
      if (!["meet", "read"].includes(action) || !Number.isInteger(cat) || cat < 0 || cat >= size) return null;
      if (action === "meet" && requestId !== undefined && (typeof requestId !== "string" || !/^[0-9a-f]{32}$/.test(requestId))) return null;
    }
    return retry(async () => {
      const old = await db.get(pk, "ALBUM");
      const album = { entityType: "ALBUM", cats: structuredClone(old?.cats ?? {}) };
      const ops = [];
      const add = (index, first, count, unread) => {
        const previous = album.cats[index];
        const total = (previous?.count ?? 0) + count;
        if (!Number.isSafeInteger(total)) throw new Error("Album count overflow");
        album.cats[index] = previous ? { ...previous, first: Math.min(previous.first, first), count: total } : { first, count, unread: !!unread };
      };
      if (action === "load") {
        if (!digest || await db.get(pk, "IMPORT#" + digest)) return entries(old);
        rows.forEach(row => add(...row));
        ops.push(db.put(pk, "IMPORT#" + digest, { entityType: "ALBUM_IMPORT", digest, importedAt: now }));
      } else if (action === "meet") {
        if (requestId !== undefined) {
          const marker = await db.get(pk, "MEET#" + requestId);
          if (marker && marker.expiresAt > now) return entries(old);
          const op = db.put(pk, "MEET#" + requestId, { entityType: "ALBUM_MEET", createdAt: now,
            expiresAt: now + 7 * dayMs, ttlExpiresAt: ttl(now + 7 * dayMs) }, "attribute_not_exists(PK) OR expiresAt<=:now");
          op.Put.ExpressionAttributeValues = { ":now": now };
          ops.push(op);
        }
        add(cat, now, 1, true);
      } else {
        if (!album.cats[cat] || !album.cats[cat].unread) return entries(old);
        album.cats[cat].unread = false;
      }
      ops.push(cas(db, pk, "ALBUM", album, old));
      await db.transact(db.guard(ops, session));
      return entries(album);
    });
  }
  async function syncAchievements(username, snapshot, session) {
    const { source, clicks, wins, spins, secrets = [] } = snapshot ?? {};
    if (typeof source !== "string" || !/^[0-9a-f]{32}$/.test(source) ||
      ![clicks, wins, spins].every(n => Number.isInteger(n) && n >= 0 && n <= 2147483647) ||
      !Array.isArray(secrets) || secrets.length > secretIds.size || secrets.some(id => !secretIds.has(id) || !publicTitle(id))) return null;
    const pk = accountKey(username), sk = "ACHIEVEMENT#SOURCE#" + source;
    return retry(async () => {
      const [old, summary] = await Promise.all([db.get(pk, sk), db.get(pk, "ACHIEVEMENT#TOTALS")]);
      const next = { entityType: "ACHIEVEMENT_SOURCE" }, total = { entityType: "ACHIEVEMENT_TOTALS" };
      for (const [name, value] of Object.entries({ clicks, wins, spins })) {
        next[name] = Math.max(old?.[name] ?? 0, value);
        total[name] = (summary?.[name] ?? 0) + next[name] - (old?.[name] ?? 0);
        if (!Number.isSafeInteger(total[name])) throw new Error("Achievement count overflow");
      }
      const found = new Set([...(summary?.secrets ?? []), ...secrets]);
      if (found.size) total.secrets = found;
      const ops = [];
      if (clicks || wins || spins) ops.push(cas(db, pk, sk, next, old));
      if (ops.length || secrets.length) {
        ops.push(cas(db, pk, "ACHIEVEMENT#TOTALS", total, summary));
        await db.transact(db.guard(ops, session));
      }
      return { clicks: total.clicks, wins: total.wins, spins: total.spins, ...(found.size ? { secrets: [...found].sort() } : {}) };
    });
  }
  return { syncAlbum, syncAchievements };
}
