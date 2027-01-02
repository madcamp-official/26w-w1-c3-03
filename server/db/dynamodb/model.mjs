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

// 오늘의 단어
export const dailyWords = "DAILY#WORDS";
export const dailyPK = day => "DAILY#" + day;
export const dailyPlaySK = browser => "PLAY#" + browser;
export const dailyAccountSK = username => accountKey(username);
export const dailyPlay = ({ day, browser, username, startedAt, guessedAt, solvedAt, guesses, version, name }) => ({
  entityType: "DAILY_PLAY", day, browser, username: username ?? null, startedAt, guessedAt: guessedAt ?? null,
  solvedAt: solvedAt ?? null, guesses: guesses ?? [], version: version ?? 1, ...(name && { name }) });

// 혼자 하는 게임의 랭킹. SK는 계정이나 브라우저와 이름이다.
export const rankingPK = game => "RANKING#" + game;
export const rankingSK = owner => "SCORE#" + owner;
export const gameScore = ({ name, member, score, createdAt }) => ({ entityType: "GAME_SCORE", name, member, score, createdAt });

// 미니게임 플레이 횟수
export const gamePlaysPK = day => "PLAYS#" + day;
export const gamePlaysSK = (mode, game) => mode + "#" + game;
export const gamePlay = ({ mode, game, plays }) => ({ entityType: "GAME_PLAY", mode, game, plays });
