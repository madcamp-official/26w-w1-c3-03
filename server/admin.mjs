import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { recentGamePlays } from "./gamePlays.mjs";

import catalog from "./catalog.json" with { type: "json" };
import { readAchievements, publicTitle } from "./achievements.mjs";
import { goals, challengeList, titleList } from "./achievementRules.mjs";

import { totals } from "./usage.mjs";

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

async function usage(db, owner) {
  if (db.driver === "dynamodb") return db.readUsage?.(owner) ?? {};
  return Object.fromEntries(db.prepare("SELECT metric, amount FROM usage_counts WHERE owner=?").all(owner)
    .map(({metric, amount}) => [metric, amount]));
}

async function profile(db, username) {
  const key = username.toLowerCase();
  const [counts, entries, values] = await Promise.all(db.driver === "dynamodb"
    ? [db.readAchievements(key), db.readAlbum(key), usage(db,key)]
    : [readAchievements(db,key), db.prepare("SELECT cat, first_met, encounters, unread FROM cat_album WHERE username=?").all(key), usage(db,key)]);
  const album = catalog.cats.map(([name], i) => {
    const entry = db.driver === "dynamodb" ? entries[i] : entries.find(e => e.cat === i);
    return {name, encounters:entry?.count ?? entry?.encounters ?? 0,
      first_met:entry?.first ?? entry?.first_met, unread:!!entry?.unread};
  });
  const encounters = album.map(e => e.encounters);
  counts.chats = encounters.reduce((sum, n) => sum + n, 0);
  const challenges = challengeList(counts, encounters);
  return {
    username, album, totals: totals(values),
    usage: values.rooms ? {rooms:values.rooms, messages:values.messages ?? 0, duration:values.duration ?? 0} : null,
    goals: Object.entries(goals).map(([id, {title, levels}]) => ({title, levels, value:counts[id]})),
    titles: titleList(counts, encounters.every(Boolean), challenges).map(item => ({
      ...item, name:publicTitle(item.id), detail:item.id === "perfect" ? "히든 업적 달성" : item.detail,
    })),
  };
}

function pagination(count, params, size) {
  const pages = Math.max(1, Math.ceil(count / size));
  const page = Math.min(pages, Number(params.get("page") ?? 1));
  return {page, pages, count, offset:(page - 1) * size};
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
  const requested = Number(params.get("page") ?? 1);
  if (!Number.isSafeInteger(requested) || requested < 1) return send(400, {error:"페이지 번호를 확인하세요."});
  switch (params.get("view") ?? "overview") {
    case "overview": {
      let days = Number(params.get("days") ?? 7);
      let end = now;
      if (params.has("from") || params.has("to")) {
        const parse = date => {
          const time = Date.parse(date);
          return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? time - korea : NaN;
        };
        const start = parse(params.get("from"));
        end = parse(params.get("to")) + day - 1;
        days = (end + 1 - start) / day;
        if (!(days >= 1 && days <= 366 && start <= now && end < now + day))
          return send(400, {error:"오늘까지 최대 366일을 선택하세요."});
      } else if (![7, 14, 30, 90, 365].includes(days)) return send(400, {error:"기간을 확인하세요."});
      end = Math.min(end, now);
      const [{series,hours,reportAt}, plays, stats] = await Promise.all([
        directory ? db.report(end, days) : cachedReport(db, end, days),
        recentGamePlays(db, end, days), usage(db, ""),
      ]);
      Object.assign(data, {series, hours, reportAt, plays, totals:totals(stats)});
      break;
    }
    case "profile": {
      const name = params.get("user")?.toLowerCase();
      const member = directory ? directory.find(row => row.username.toLowerCase() === name)
        : db.prepare("SELECT username FROM accounts WHERE username=?").get(name ?? "");
      if (!member) return send(404, {error:"회원이 없습니다."});
      if (directory && !db.readAlbum) return send(503, {error:"저장소를 확인하세요."});
      return send(200, await profile(db, member.username));
    }
    case "archive": {
      const id = params.get("room");
      if (id && id.length > 80) return send(400, {error:"방 번호를 확인하세요."});
      if (directory) {
        if (!db.archive) return send(503, {error:"저장소를 확인하세요."});
        const records = (await db.archive()).filter(row => !id || row.id === id);
        data.paging = pagination(records.length, params, pageSize);
        data.records = records.slice(data.paging.offset, data.paging.offset + pageSize);
      } else {
        const where = id ? " WHERE id=?" : "";
        const args = id ? [id] : [];
        const count = db.prepare("SELECT count(*) n FROM rooms" + where).get(...args).n;
        data.paging = pagination(count, params, pageSize);
        data.records = db.prepare(`SELECT id, started_at, ended_at,
          (SELECT group_concat(nickname, ' · ') FROM participants WHERE room_id=rooms.id) names,
          message_count messages FROM rooms${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, pageSize, data.paging.offset);
      }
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
      if (directory) {
        const {errors, errorCounts} = await db.adminErrors(now, true);
        data.paging = pagination(errors.length, params, 100);
        data.errors = errors.slice(data.paging.offset, data.paging.offset + 100);
        data.errorCounts = errorCounts;
        break;
      }
      data.paging = pagination(db.prepare("SELECT count(*) n FROM client_errors WHERE created_at>=?").get(now - 7 * day).n, params, 100);
      data.errors = db.prepare(`SELECT created_at, kind, retry, build, browser, line, column_no,
          operation, status, reason, retries
        FROM client_errors LEFT JOIN album_error_details ON error_id = id WHERE created_at >= ? ORDER BY id DESC LIMIT 100 OFFSET ?`).all(now - 7 * day, data.paging.offset);
      data.errorCounts = db.prepare(`SELECT kind, count(*) n FROM client_errors
        WHERE created_at >= ? GROUP BY kind ORDER BY n DESC`).all(now - day);
      break;
    case "security":
      if (directory) {
        const events = await db.adminEvents(true);
        data.paging = pagination(events.length, params, 50);
        data.events = events.slice(data.paging.offset, data.paging.offset + 50);
        break;
      }
      data.paging = pagination(db.prepare("SELECT count(*) n FROM admin_events").get().n, params, 50);
      data.events = db.prepare("SELECT created_at, actor, action, target FROM admin_events ORDER BY id DESC LIMIT 50 OFFSET ?").all(data.paging.offset);
      break;
    default: return send(400, {error:"잘못된 화면입니다."});
  }
  return send(200, data);
}
