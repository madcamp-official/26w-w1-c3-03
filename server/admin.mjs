import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { recentGamePlays } from "./gamePlays.mjs";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const script = read("./admin-client.js");
const digest = createHash("sha256").update(script).digest("base64");
const page = read("./admin.html").replace("/* admin-client */", () => script);
const pageSize = 20;
const day = 86400000;
const korea = 9 * 3600000;

export function updateAdmin(db, actor, action, target, salt, key, session) {
  if (db?.driver === "dynamodb") return db.updateAdmin(actor, action, target, salt, key, session);
  db.exec("BEGIN IMMEDIATE");
  try {
    if (action === "password") {
      db.prepare("UPDATE accounts SET salt=?, password_hash=? WHERE username=?").run(salt, key, actor);
    }
    const { changes } = db.prepare("DELETE FROM sessions WHERE username=?").run(target);
    db.prepare("INSERT INTO admin_events(created_at,actor,action,target) VALUES(?,?,?,?)")
      .run(Date.now(), actor, action, target);
    db.exec("COMMIT");
    return { removed: changes };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// 서버의 시간대 설정과 관계없이 한국 시각 자정으로 구분한다.
export function report(db, now, days) {
  const start = Math.floor((now + korea) / day) * day - korea - (days - 1) * day;
  const series = Array.from({ length: days }, (_, i) => ({
    date: new Date(start + i * day + korea).toISOString().slice(0, 10),
    rooms: 0, messages: 0, signups: 0, completed: 0, duration: 0, participants: 0,
  }));
  for (const [metric, table, field, extra] of [
    ["rooms", "rooms", "started_at", ", count(ended_at) completed, coalesce(sum(ended_at-started_at),0) duration"],
    ["messages", "messages", "sent_at", ""],
    ["signups", "account_activity", "registered_at", ""],
  ]) {
    const rows = db.prepare(`SELECT CAST((${field}-?)/${day} AS INTEGER) AS idx, count(*) AS ${metric} ${extra}
      FROM ${table} WHERE ${field} BETWEEN ? AND ? GROUP BY idx`).all(start, start, now);
    for (const {idx, ...counts} of rows) Object.assign(series[idx], counts);
  }
  const visitors = db.prepare(`SELECT CAST((started_at-?)/${day} AS INTEGER) idx, count(DISTINCT client_id_hash) n
    FROM rooms JOIN participants ON room_id=rooms.id WHERE started_at BETWEEN ? AND ? GROUP BY idx`)
    .all(start, start, now);
  for (const { idx, n } of visitors) series[idx].participants = n;
  const hours = Array(24).fill(0);
  for (const row of db.prepare(`SELECT ((started_at+?)/3600000)%24 h, count(*) n
      FROM rooms WHERE started_at BETWEEN ? AND ? GROUP BY h`).all(korea, start, now)) hours[row.h] = row.n;
  return { series, hours };
}

function members(db, params, now) {
  const query = (params.get("q") ?? "").trim().toLowerCase();
  const requested = Number(params.get("page") ?? 1);
  const filters = new Map([["all","1"], ["admin","admin=1"], ["member","admin=0"], ["active","sessions>0"]]);
  const orders = new Map([["name","username"], ["recent","last_login DESC, username"],
    ["joined","registered_at DESC, username"], ["sessions","sessions DESC, username"]]);
  const filter = filters.get(params.get("filter") ?? "all");
  const order = orders.get(params.get("sort") ?? "name");
  if (!filter || !order || !Number.isSafeInteger(requested) || requested < 1 || query.length > 20) return null;
  const from = `FROM (
    SELECT a.username, d.username IS NOT NULL admin, t.registered_at, t.last_login,
      (SELECT count(*) FROM sessions s WHERE s.username=a.username AND expires_at>?) sessions
    FROM accounts a LEFT JOIN administrators d USING(username) LEFT JOIN account_activity t USING(username)
    WHERE instr(lower(a.username),?)>0
  ) WHERE ${filter}`;
  const count = db.prepare("SELECT count(*) n " + from).get(now, query).n;
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const current = Math.min(requested, pages);
  const rows = db.prepare(`SELECT * ${from} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(now, query, pageSize, (current - 1) * pageSize);
  return { count, pages, page: current, members: rows };
}

// Keep only aggregate data. Authorization, users, sessions and live counts are always queried afresh.
const reports = new WeakMap();
export function cachedReport(db, now, days) {
  let cache = reports.get(db);
  if (!cache) reports.set(db, cache = new Map());
  const previous = cache.get(days);
  const date = Math.floor((now + korea) / day);
  if (previous && previous.date === date && now >= previous.reportAt && now - previous.reportAt < 15000) {
    return previous;
  }
  const entry = { ...report(db, now, days), reportAt: now, date };
  cache.set(days, entry);
  return entry;
}

export async function serveAdmin({ db, req, res, action, send, getActivity, actor, health }) {
  if (action === "admin") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": `default-src 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
      "Referrer-Policy": "no-referrer",
    });
    return res.end(page);
  }
  const params = new URL(req.url, "http://localhost").searchParams;
  const now = Date.now();
  const directory = db?.driver === "dynamodb" ? await db.adminMembers(now) : null;
  const total = directory ? directory.length : db.prepare("SELECT count(*) n FROM accounts").get().n;
  const activity = getActivity();
  if (action === "admin/stats") {
    const list = directory ? db.memberPage(directory, params) : members(db, params, now);
    if (!list) return send(400, { error: "검색 조건을 확인해 주세요." });
    const { online, waiting, rooms } = activity;
    return send(200, { online, waiting, rooms, total, ...list,
      members: list.members.map(({username, admin}) => ({username, admin})) });
  }
  const data = { ...activity, total, actor, now, uptime: Math.floor(process.uptime()),
    sessions: directory ? directory.reduce((sum, row) => sum + row.sessions, 0) : db.prepare("SELECT count(*) n FROM sessions WHERE expires_at>?").get(now).n };
  switch (params.get("view") ?? "overview") {
    case "overview": {
      const days = Number(params.get("days") ?? 7);
      if (![7, 14, 30].includes(days)) return send(400, {error:"기간을 확인하세요."});
      const { series, hours, reportAt } = directory ? await db.report(now, days) : cachedReport(db, now, days);
      Object.assign(data, { series, hours, reportAt, plays: await recentGamePlays(db, now, days) });
      break;
    }
    case "members": {
      const list = directory ? db.memberPage(directory, params) : members(db, params, now);
      if (!list) return send(400, {error:"검색 조건을 확인하세요."});
      Object.assign(data, list);
      break;
    }
    case "health":
      Object.assign(data, await health.snapshot(req));
      break;
    case "errors":
      if (directory) { Object.assign(data, await db.adminErrors(now)); break; }
      data.errors = db.prepare(`SELECT created_at, kind, retry, build, browser, line, column_no,
          operation, status, reason, retries
        FROM client_errors LEFT JOIN album_error_details ON error_id = id WHERE created_at >= ? ORDER BY id DESC LIMIT 100`).all(now - 7 * day);
      data.errorCounts = db.prepare(`SELECT kind, count(*) n FROM client_errors
        WHERE created_at >= ? GROUP BY kind ORDER BY n DESC`).all(now - day);
      break;
    case "security":
      if (directory) { data.events = await db.adminEvents(); break; }
      data.events = db.prepare("SELECT created_at, actor, action, target FROM admin_events ORDER BY id DESC LIMIT 50").all();
      break;
    default: return send(400, {error:"잘못된 화면입니다."});
  }
  return send(200, data);
}
