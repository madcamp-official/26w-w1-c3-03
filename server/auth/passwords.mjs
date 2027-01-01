import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { MAX_HASH_JOBS } from "./config.mjs";
import { AuthError } from "./errors.mjs";

const derive = promisify(scrypt);
const PARAMETERS = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const PREFIX = "scrypt$32768$8$3";
export const DUMMY_PASSWORD_HASH = `${PREFIX}$${"00".repeat(16)}$${"00".repeat(64)}`;
let jobs = 0;

async function deriveKey(password, salt) {
  if (jobs >= MAX_HASH_JOBS) throw new AuthError(503, "AUTH_BUSY");
  jobs++;
  try {
    return await derive(password, salt, 64, PARAMETERS);
  } finally {
    jobs--;
  }
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return `${PREFIX}$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function verifyPassword(password, encoded) {
  if (typeof encoded !== "string") return false;
  const parts = encoded.split("$");
  if (parts.length !== 6 || parts.slice(0, 4).join("$") !== PREFIX
      || !/^[0-9a-f]{32}$/.test(parts[4]) || !/^[0-9a-f]{128}$/.test(parts[5])) return false;
  const actual = await deriveKey(password, Buffer.from(parts[4], "hex"));
  return timingSafeEqual(actual, Buffer.from(parts[5], "hex"));
}
