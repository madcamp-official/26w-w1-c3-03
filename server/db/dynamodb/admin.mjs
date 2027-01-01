import { randomUUID } from "node:crypto";
import { accountKey, dayOf, dayMs, parallel, ttl } from "./model.mjs";

export function createAdmin(db) {
  async function appendLog(kind, event) {
    const op = db.update("LOG#" + kind, "SEQUENCE", "ADD #next :one", { ":one": 1 }, "", { "#next": "next" });
    op.Update.ReturnValues = "ALL_NEW";
    const sequence = (await db.single(op)).Attributes.next;
    const slot = sequence % (kind === "CLIENT" ? 5000 : 100);
    const entry = { ...event, sequence, eventId: randomUUID(), entityType: kind + "_ERROR",
      ...(kind === "CLIENT" ? { ttlExpiresAt: ttl(event.created_at + 7 * dayMs) } : {}) };
    const write = db.put("LOG#" + kind, "SLOT#" + String(slot).padStart(4, "0"), entry,
      "attribute_not_exists(PK) OR #seq<:seq OR (#seq=:seq AND eventId=:id)");
    write.Put.ExpressionAttributeNames = { "#seq": "sequence" };
    write.Put.ExpressionAttributeValues = { ":seq": sequence, ":id": entry.eventId };
    try { await db.single(write); }
    catch(error) {
      if(error.name!=="ConditionalCheckFailedException")throw error;
      const current=await db.get("LOG#"+kind,"SLOT#"+String(slot).padStart(4,"0"));
      // 오래 지연된 로그는 슬롯 보관 상한 밖으로 밀려났을 수 있다. 최신 항목은 보존한다.
      if(current?.sequence>sequence||current?.sequence===sequence&&current.eventId===entry.eventId)return;
      throw error;
    }
  }
  const logs = async kind => (await db.query("LOG#" + kind, "SLOT#", kind === "CLIENT" ? 5000 : 100)).sort((a,b) => b.sequence - a.sequence);
  async function adminMembers(now) {
    const lists = await parallel(Array.from({ length: 16 }, (_, i) => String(i).padStart(2, "0")),
      b => db.query("MEMBERS#" + b, "ACCOUNT#", 5000));
    const directory = lists.flat();
    if (directory.length > 5000) throw new Error("Admin member query budget exceeded");
    return parallel(directory, async member => {
      const refs = await db.query(accountKey(member.username), "SESSION#");
      return { username: member.username, admin: Number(member.isAdmin), registered_at: member.registeredAt,
        last_login: member.lastLoginAt, sessions: refs.filter(x => x.authVersion === member.authVersion && x.expiresAt > now).length };
    });
  }
  function memberPage(directory, params) {
    const q = (params.get("q") ?? "").trim().toLowerCase();
    const page = Number(params.get("page") ?? 1), filter = params.get("filter") ?? "all", sort = params.get("sort") ?? "name";
    if (!Number.isSafeInteger(page) || page < 1 || q.length > 20 || !["all","admin","member","active"].includes(filter) ||
      !["name","recent","joined","sessions"].includes(sort)) return null;
    const compareName = (a,b) => a.username.toLowerCase() < b.username.toLowerCase() ? -1 : a.username.toLowerCase() > b.username.toLowerCase() ? 1 : 0;
    const rows = directory.filter(x => x.username.toLowerCase().includes(q) &&
      (filter === "all" || filter === "admin" && x.admin || filter === "member" && !x.admin || filter === "active" && x.sessions > 0));
    const field = { recent: "last_login", joined: "registered_at", sessions: "sessions" }[sort];
    rows.sort((a,b) => (field ? (b[field] ?? -1) - (a[field] ?? -1) : 0) || compareName(a,b));
    const count = rows.length, pages = Math.max(1, Math.ceil(count / 20)), current = Math.min(page, pages);
    return { count, pages, page: current, members: rows.slice((current-1)*20,current*20) };
  }
  const cache = new Map();
  async function report(now, days) {
    const previous = cache.get(days);
    if (previous && dayOf(previous.reportAt) === dayOf(now) && now >= previous.reportAt && now - previous.reportAt < 15000) return previous;
    const start = Math.floor((now + 9*3600000) / dayMs) * dayMs - 9*3600000 - (days-1)*dayMs;
    const dates=Array.from({length:days},(_,i)=>dayOf(start+i*dayMs));
    const all=await db.batchGet(dates.flatMap(date=>Array.from({length:16},(_,i)=>["METRIC#"+date+"#"+String(i).padStart(2,"0"),"COUNTS"])));
    const series = dates.map(date => {
      const buckets=all.filter(item=>item.PK.startsWith(db.namespace+"METRIC#"+date+"#"));
      const row = { date, rooms: 0, messages: 0, signups: 0, completed: 0, duration: 0, participants: 0, hours: Array(24).fill(0) };
      for (const bucket of buckets.filter(Boolean)) {
        for (const field of ["rooms","messages","signups","completed","participants"]) row[field] += bucket[field] ?? 0;
        row.duration += bucket.durationMs ?? 0;
        for (let h=0; h<24; h++) row.hours[h] += bucket["h"+h] ?? 0;
      }
      return row;
    });
    const hours = Array(24).fill(0);
    for (const row of series) { row.hours.forEach((n,h) => hours[h] += n); delete row.hours; }
    const entry = { series, hours, reportAt: now };
    cache.set(days, entry);
    return entry;
  }
  async function adminErrors(now) {
    const saved = (await logs("CLIENT")).filter(x => x.created_at >= now - 7*dayMs);
    const counts = new Map();
    for (const event of saved) if (event.created_at >= now-dayMs) counts.set(event.kind,(counts.get(event.kind)??0)+1);
    return { errors: saved.slice(0,100).map(x => ({ created_at:x.created_at,kind:x.kind,retry:x.retry,build:x.build,
      browser:x.browser,line:x.line,column_no:x.column_no,operation:x.operation??null,status:x.status??null,reason:x.reason??null,retries:x.retries??null })),
    errorCounts: [...counts].map(([kind,n]) => ({kind,n})).sort((a,b)=>b.n-a.n) };
  }
  async function adminEvents() {
    return (await db.query("LOG#ADMIN","EVENT#",50,true,true)).map(({created_at,actor,action,target})=>({created_at,actor,action,target}));
  }
  return { appendLog, adminMembers, memberPage, report, adminErrors, adminEvents, serverErrors: async () =>
    (await logs("SERVER")).map(({created_at,area,operation,code})=>({created_at,area,operation,code})) };
}
