import { RATE_WINDOW_MS, RATE_MAX_ATTEMPTS } from "./config.mjs";
import { AuthError } from "./errors.mjs";

export function createAuthRateLimiter({ now = Date.now, maxAttempts = RATE_MAX_ATTEMPTS, windowMs = RATE_WINDOW_MS } = {}) {
  const attempts = new Map();
  return (key) => {
    const timestamp = now();
    for (const [entryKey, entry] of attempts) {
      if (entry.resetAt <= timestamp) attempts.delete(entryKey);
    }
    let entry = attempts.get(key);
    if (!entry) {
      if (attempts.size >= 4096) throw new AuthError(503, "AUTH_BUSY");
      entry = { count: 0, resetAt: timestamp + windowMs };
      attempts.set(key, entry);
    }
    if (entry.count >= maxAttempts) {
      const error = new AuthError(429, "TOO_MANY_ATTEMPTS");
      error.retryAfter = Math.max(1, Math.ceil((entry.resetAt - timestamp) / 1000));
      throw error;
    }
    entry.count++;
  };
}
