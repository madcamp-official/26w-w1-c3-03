// Each browser session reports its cumulative counts. Replaying an upload or
// receiving two batches out of order must not count the same clicks twice.
export function syncAchievements(db, username, snapshot) {
  const { source, clicks, wins, spins } = snapshot ?? {};
  if (typeof source !== "string" || !/^[0-9a-f]{32}$/.test(source) ||
      ![clicks, wins, spins].every(n => Number.isInteger(n) && n >= 0 && n <= 2147483647)) return null;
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
  return db.prepare(`
    SELECT coalesce(sum(clicks), 0) AS clicks, coalesce(sum(wins), 0) AS wins,
           coalesce(sum(spins), 0) AS spins
    FROM achievement_counts WHERE username = ?
  `).get(username);
}
