import { createHash, randomBytes } from "node:crypto";
import catalog from "./catalog.json" with { type: "json" };

const groups = ["같이해요", "질문", "잡담"];
const clean = value => typeof value === "string" ? value.trim() : "";

// A board-specific pseudonym never exposes the account, chat or session ID.
export function community(db, req, res, body, send, fail) {
  const query = new URLSearchParams(req.url.split("?")[1]);
  const cookie = req.headers.cookie?.match(/(?:^|;\s*)flow_board=([a-f0-9]{48})(?:;|$)/)?.[1];
  const key = cookie ?? randomBytes(24).toString("hex");
  if (!cookie) {
    const secure = req.socket.encrypted || req.headers["x-forwarded-proto"] === "https";
    res.setHeader("Set-Cookie", "flow_board=" + key + "; Path=/api/auth/board; Max-Age=31536000; HttpOnly; SameSite=Lax" + (secure ? "; Secure" : ""));
  }
  const owner = createHash("sha256").update(key).digest("hex");
  const cat = parseInt(owner.slice(0, 8), 16) % catalog.cats.length;
  const writing = req.method === "POST";
  const id = Number(query.get("id"));
  const group = writing ? body?.category : query.get("category");
  if (query.has("id") && (!Number.isSafeInteger(id) || id < 1)) return fail(400, "글 번호를 확인해 주세요.");
  if (!id && (writing || group) && !groups.includes(group)) return fail(400, "분류를 선택해 주세요.");
  if (writing) {
    const text = clean(body?.body);
    const title = clean(body?.title);
    if (!text || text.length > (id ? 200 : 1000)) return fail(400, "내용과 글자 수를 확인해 주세요.");
    if (!id && (!title || title.length > 60 || /[\r\n]/.test(title))) return fail(400, "제목을 확인해 주세요.");
    const now = Date.now();
    const recent = db.prepare("SELECT count(*) AS n FROM board_entries WHERE author=? AND created>?").get(owner, now - 60000);
    if (recent.n >= 20) return fail(429, "잠시 후 다시 등록해 주세요.");
    if (id && !db.prepare("SELECT 1 FROM board_entries WHERE id=? AND parent IS NULL").get(id)) return fail(404, "글을 찾을 수 없어요.");
    const result = db.prepare("INSERT INTO board_entries(parent,category,title,body,author,cat,created) VALUES (?,?,?,?,?,?,?)")
      .run(id || null, id ? null : group, id ? null : title, text, owner, cat, now);
    return send(201, { id: id || result.lastInsertRowid });
  }
  const fields = "id,category,title,body,cat,created,author=? AS mine";
  if (id) {
    const post = db.prepare("SELECT " + fields + " FROM board_entries WHERE id=? AND parent IS NULL").get(owner, id);
    if (!post) return fail(404, "글을 찾을 수 없어요.");
    post.comments = db.prepare("SELECT " + fields + ",author=(SELECT author FROM board_entries WHERE id=?) AS writer FROM board_entries WHERE parent=? ORDER BY id")
      .all(owner, id, id);
    return send(200, post);
  }
  const before = Number(query.get("before") ?? Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(before) || before < 1) return fail(400, "목록 위치를 확인해 주세요.");
  const posts = db.prepare("SELECT " + fields + ",(SELECT count(*) FROM board_entries c WHERE c.parent=p.id) AS replies " +
    "FROM board_entries p WHERE parent IS NULL AND id<? AND (? IS NULL OR category=?) ORDER BY id DESC LIMIT 21")
    .all(owner, before, group || null, group || null);
  return send(200, { cat, posts: posts.slice(0, 20), more: posts.length > 20 });
}
