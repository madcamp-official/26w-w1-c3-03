import { readFileSync } from "node:fs";

const page = readFileSync(new URL("./admin.html", import.meta.url));
const pageSize = 20;

export function serveAdmin({ db, req, res, action, send, getActivity }) {
  if (action === "admin") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
      "Referrer-Policy": "no-referrer",
    });
    return res.end(page);
  }
  const params = new URL(req.url, "http://localhost").searchParams;
  const query = (params.get("q") ?? "").trim().toLowerCase();
  const requested = Number(params.get("page") ?? 1);
  if (!Number.isSafeInteger(requested) || requested < 1 || query.length > 20) {
    return send(400, { error: "검색 조건을 확인해 주세요." });
  }
  const total = db.prepare("SELECT count(*) AS n FROM accounts").get().n;
  const filter = "WHERE instr(lower(username), ?) > 0";
  const count = query ? db.prepare("SELECT count(*) AS n FROM accounts " + filter).get(query).n : total;
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const current = Math.min(requested, pages);
  const members = db.prepare(`
    SELECT username, EXISTS (SELECT 1 FROM administrators a WHERE a.username = accounts.username) AS admin
    FROM accounts ${filter} ORDER BY username LIMIT ? OFFSET ?`)
    .all(query, pageSize, (current - 1) * pageSize);
  return send(200, { ...getActivity(), total, count, page: current, pages, members });
}
