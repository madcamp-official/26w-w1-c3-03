import { isIP } from "node:net";

function normalize(value) {
  if (typeof value !== "string" || value.includes("%") || !isIP(value)) return null;
  if (isIP(value) === 4) return value;
  const canonical = new URL("http://[" + value + "]/").hostname.slice(1, -1);
  if (!canonical.startsWith("::ffff:")) return canonical;
  const [hi, lo] = canonical.slice(7).split(":").map(part => parseInt(part, 16));
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

const trusted = new Set((process.env.TRUSTED_PROXY_IPS ?? "127.0.0.1,::1")
  .split(",").map(ip => normalize(ip.trim())).filter(Boolean));

export function clientAddress(req) {
  const peer = normalize(req.socket.remoteAddress) ?? "unknown";
  // Only the final address appended or overwritten by the immediate proxy is trusted.
  if (trusted.has(peer)) {
    const last = req.headers["x-forwarded-for"]?.split(",").at(-1)?.trim();
    const ip = last && normalize(last);
    if (ip) return { ip, forwarded: true };
  }
  return { ip: peer, forwarded: false };
}

export function createHealth() {
  let db;
  const pending = [];
  let flushing;
  function flushDynamo() {
    if (flushing) return flushing;
    flushing = (async () => {
      try {
        while (pending.length) {
          const event = pending[0];
          await db.recordServer(event);
          const index = pending.indexOf(event);
          if (index >= 0) pending.splice(index, 1);
        }
      } catch { /* 저장 실패를 다시 기록하지 않는다. */ }
    })().finally(() => { flushing = undefined; });
    return flushing;
  }
  function flush() {
    if (!db || !pending.length) return;
    if (db.driver === "dynamodb") return flushDynamo();
    try {
      const insert = db.prepare("INSERT INTO server_events(created_at,area,operation,code) VALUES(?,?,?,?)");
      while (pending.length) {
        const event = pending[0];
        insert.run(event.created_at, event.area, event.operation, event.code);
        pending.shift();
      }
    } catch { /* A write failure must not recursively generate more errors. */ }
  }
  function record(area, operation, error) {
    const code = /^[A-Z][A-Z0-9_]{1,47}$/.test(error?.code) ? error.code : "UNKNOWN";
    pending.push({ created_at: Date.now(), area, operation, code });
    if (pending.length > 100) pending.shift();
    if (pending.length === 1) flush();
  }
  return {
    flush,
    attach(database) { db = database; flush(); },
    record,
    ready() {
      if (!db) return false;
      if (db.driver === "dynamodb") return db.probe();
      try {
        db.prepare("SELECT 1 FROM accounts LIMIT 1").get();
        return true;
      } catch (error) {
        record("db", "probe", error);
        return false;
      }
    },
    snapshot(req) {
      if (db?.driver === "dynamodb") return (async () => {
        await flush();
        const saved = await db.healthSnapshot();
        return { ...saved, rss:process.memoryUsage().rss, forwarded:clientAddress(req).forwarded,
          unsaved:pending.length, failures:pending.slice().reverse().concat(saved.failures).slice(0,100) };
      })();
      flush();
      let saved = [];
      try {
        saved = db.prepare("SELECT created_at,area,operation,code FROM server_events ORDER BY id DESC LIMIT 100").all();
      } catch (error) { record("db", "history", error); }
      return {
        rss: process.memoryUsage().rss,
        dbBytes: db.prepare("PRAGMA page_count").get().page_count * db.prepare("PRAGMA page_size").get().page_size,
        forwarded: clientAddress(req).forwarded,
        unsaved: pending.length,
        failures: pending.slice().reverse().concat(saved).slice(0, 100),
      };
    },
  };
}
