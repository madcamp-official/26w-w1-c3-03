import titles from "./titles.json" with { type: "json" };

export const secretIds = new Set(["explore", "rapid", "night", "draw", "lucky", "streak", "perfect", "rebound", "buffet"]);
export function publicTitle(id) {
  return typeof id === "string" && Object.hasOwn(titles, id) ? titles[id] : undefined;
}

// Each browser session reports its cumulative counts. Replaying an upload or
// receiving two batches out of order must not count the same clicks twice.
export function syncAchievements(db, username, snapshot, session) {
  if (db?.driver === "dynamodb") return db.syncAchievements(username, snapshot, session);
  const { source, clicks, wins, spins } = snapshot ?? {};
  if (typeof source !== "string" || !/^[0-9a-f]{32}$/.test(source) ||
      ![clicks, wins, spins].every(n => Number.isInteger(n) && n >= 0 && n <= 2147483647)) return null;
  const { secrets = [] } = snapshot;
  if (!Array.isArray(secrets) || secrets.length > secretIds.size ||
      secrets.some(id => !secretIds.has(id) || !publicTitle(id))) return null;
  if (secrets.length) {
    const insert = db.prepare("INSERT OR IGNORE INTO achievement_secrets (username, secret) VALUES (?, ?)");
    for (const id of secrets) insert.run(username, id);
  }
  if (clicks || wins || spins) {
    db.prepare(`
      INSERT INTO achievement_counts (username, source, clicks, wins, spins)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(username, source) DO UPDATE SET
        clicks = max(clicks, excluded.clicks),
        wins = max(wins, excluded.wins),
        spins = max(spins, excluded.spins)
    `).run(username, source, clicks, wins, spins);
  }
  return readAchievements(db, username);
}

export function readAchievements(db, username) {
  const counts = db.prepare(`
    SELECT coalesce(sum(clicks), 0) AS clicks, coalesce(sum(wins), 0) AS wins,
           coalesce(sum(spins), 0) AS spins
    FROM achievement_counts WHERE username = ?
  `).get(username);
  const found = db.prepare("SELECT secret FROM achievement_secrets WHERE username = ? ORDER BY secret").all(username);
  if (found.length) counts.secrets = found.map(row => row.secret);
  return counts;
}
