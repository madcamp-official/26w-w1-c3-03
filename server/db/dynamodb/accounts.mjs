import { randomUUID } from "node:crypto";
import { accountKey, sessionKey, shard, dayOf, ttl, conflict, retry, counters } from "./client.mjs";

import { directoryItem } from "./model.mjs";
export function createAccounts(db) {
  const profile = username => db.get(accountKey(username), "PROFILE");
  const directory = (value, creating = false) => db.put("MEMBERS#" + shard(value.username.toLowerCase()), accountKey(value.username),
    directoryItem(value), creating ? "attribute_not_exists(PK)" : "attribute_exists(PK)");
  const accounts = {
    async find(username) {
      const p = await profile(username);
      return p && { ...p, salt: Buffer.from(p.salt), password_hash: Buffer.from(p.passwordHash) };
    },
    async session(hash, now) {
      if (!/^[a-f0-9]{64}$/.test(hash)) return null;
      const session = await db.get(sessionKey(hash), "META");
      if (!session || session.expiresAt <= now) return null;
      const p = await db.get(session.accountKey, "PROFILE");
      if (!p || p.authVersion !== session.authVersion) return null;
      return { username: p.username, is_admin: Number(p.isAdmin), authVersion: p.authVersion, tokenHash: hash, expiresAt: session.expiresAt };
    },
    async owner(hash, now) { return (await accounts.session(hash, now))?.username ?? null; },
    async member(username) { const p = await profile(username); return p && !p.isAdmin ? { username: p.username } : undefined; },
    async signup(username, salt, passwordHash) {
      const now = Date.now();
      const p = { entityType: "ACCOUNT", username, salt, passwordHash, isAdmin: false, registeredAt: now,
        lastLoginAt: null, authVersion: 0, passwordVersion: 0, sessionSetVersion: 0 };
      try {
        await db.transact([db.put(accountKey(username), "PROFILE", p), directory(p, true),
          ...counters(db, [{ day: dayOf(now), bucket: shard(username.toLowerCase()), fields: { signups: 1 } }])]);
        return { changes: 1 };
      } catch (error) {
        if (conflict(error) && await profile(username)) return { changes: 0 };
        throw error;
      }
    },
    async login(expected, key, hash, expiresAt, previousHash, now) {
      return retry(async () => {
        const p = await profile(expected.username);
        if (!p || p.passwordVersion !== expected.passwordVersion || p.authVersion !== expected.authVersion ||
          !Buffer.from(p.passwordHash).equals(key)) return false;
        const old = previousHash ? await db.get(sessionKey(previousHash), "META") : null;
        const data = { entityType: "SESSION", accountKey: accountKey(p.username), username: p.username,
          authVersion: p.authVersion, expiresAt, ttlExpiresAt: ttl(expiresAt) };
        const ops = [db.update(accountKey(p.username), "PROFILE", "SET lastLoginAt=:now ADD sessionSetVersion :one",
          { ":now": now, ":one": 1, ":v": p.authVersion, ":pv": p.passwordVersion, ":hash": key },
          "attribute_exists(PK) AND authVersion=:v AND passwordVersion=:pv AND passwordHash=:hash"),
        directory({ ...p, lastLoginAt: now }), db.put(sessionKey(hash), "META", data),
        db.put(accountKey(p.username), sessionKey(hash), { ...data, entityType: "SESSION_REF" })];
        if (old && previousHash !== hash) {
          ops.push(db.remove(sessionKey(previousHash), "META"), db.remove(old.accountKey, sessionKey(previousHash)));
          if (old.accountKey !== accountKey(p.username)) ops.push(db.update(old.accountKey, "PROFILE", "ADD sessionSetVersion :one", { ":one": 1 }));
        }
        await db.transact(ops);
        return true;
      });
    },
    async logout(hash) {
      const old = await db.get(sessionKey(hash), "META");
      if (!old) return;
      await db.transact([db.remove(sessionKey(hash), "META"), db.remove(old.accountKey, sessionKey(hash)),
        db.update(old.accountKey, "PROFILE", "ADD sessionSetVersion :one", { ":one": 1 })]);
    },
  };
  async function updateAdmin(actor, action, target, salt, key, session) {
    return retry(async () => {
      const p = await profile(target);
      if (!p || action === "revoke" && p.isAdmin) throw new Error("Invalid administrator target");
      if (["grant", "demote"].includes(action) && p.isAdmin === (action === "grant")) return { removed: 0 };
      const refs = await db.query(accountKey(target), "SESSION#");
      const now = Date.now();
      const version = p.authVersion + 1;
      const isAdmin = action === "grant" ? true : action === "demote" ? false : p.isAdmin;
      const values = { ":v": version, ":old": p.authVersion, ":set": p.sessionSetVersion, ":admin": isAdmin };
      let expression = "SET authVersion=:v, isAdmin=:admin";
      if (action === "password") {
        expression += ", salt=:salt, passwordHash=:hash, passwordVersion=:pv";
        Object.assign(values, { ":salt": salt, ":hash": key, ":pv": p.passwordVersion + 1 });
      }
      const ops = [db.update(accountKey(target), "PROFILE", expression, values,
        "attribute_exists(PK) AND authVersion=:old AND sessionSetVersion=:set"),
      directory({ ...p, isAdmin, authVersion: version }),
      db.put("LOG#ADMIN", "EVENT#" + String(now).padStart(16, "0") + "#" + randomUUID(),
        { entityType: "ADMIN_EVENT", created_at: now, actor, action, target: p.username })];
      if (session) db.guard(ops, session, true);
      await db.transact(ops);
      return { removed: refs.filter(ref => ref.authVersion === p.authVersion).length };
    });
  }
  return { accounts, profile, directory, updateAdmin };
}
