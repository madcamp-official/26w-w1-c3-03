import { createHash } from "node:crypto";

export const dayMs = 86400000;
export const dayOf = time => new Date(time + 9 * 3600000).toISOString().slice(0, 10);
export const shard = id => String(createHash("sha256").update(id).digest()[0] % 16).padStart(2, "0");
export const accountKey = name => "ACCOUNT#" + name.toLowerCase();
export const sessionKey = hash => "SESSION#" + hash;
export const ttl = time => Math.ceil(time / 1000);

export async function parallel(values, action, concurrency = 6) {
  const results = new Array(values.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, async () => {
    for (;;) { const index = next++; if (index >= values.length) return; results[index] = await action(values[index], index); }
  }));
  return results;
}

export function directoryItem(profile) {
  return { entityType: "MEMBER", username: profile.username, accountKey: accountKey(profile.username),
    isAdmin: profile.isAdmin, registeredAt: profile.registeredAt, lastLoginAt: profile.lastLoginAt, authVersion: profile.authVersion };
}
