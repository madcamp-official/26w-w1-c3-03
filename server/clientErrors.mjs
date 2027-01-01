const types = new Set(["script", "style", "startup", "timeout", "runtime", "render", "promise", "session", "album", "achievement", "account", "queue"]);
const fields = new Set(["kind", "retry", "build", "line", "column", "album"]);
const position = value => Number.isInteger(value) && value >= 0 && value <= 10000000;

function browserFamily(agent) {
  for (const [pattern, name] of [
    [/Edg(?:A|iOS)?\/(\d{1,3})/, "Edge"], [/SamsungBrowser\/(\d{1,3})/, "Samsung"],
    [/(?:Firefox|FxiOS)\/(\d{1,3})/, "Firefox"], [/(?:Chrome|CriOS)\/(\d{1,3})/, "Chrome"],
    [/Version\/(\d{1,3}).*Safari/, "Safari"],
  ]) {
    const match = agent.match(pattern);
    if (match) return name + " " + match[1];
  }
  return "기타";
}

// 브라우저가 보낸 비인증 진단 자료다. 메시지, 스택, 사용자 식별자, 전체 URL은 수집하지 않는다.
export function createErrorCollector(db, record = () => {}) {
  let reset = 0, count = 0;
  return async function collect(req, res) {
    const end = status => res.writeHead(status, { "Cache-Control":"no-store" }).end();
    if (req.method !== "POST") return end(405);
    if (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") return end(403);
    if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")) return end(415);
    if (Date.now() >= reset) {
      reset = Date.now() + 60000;
      count = 0;
    }
    if (++count > 120) return end(429);
    if (Number(req.headers["content-length"]) > 512) return end(413);
    let value;
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 512) return end(413);
        chunks.push(chunk);
      }
      value = JSON.parse(Buffer.concat(chunks).toString());
    } catch { return end(400); }
    if (!types.has(value?.kind) || Object.keys(value).some(key => !fields.has(key)) ||
        typeof value.retry !== "boolean" || !position(value.line) || !position(value.column) ||
        !(value.build === null || (typeof value.build === "string" && /^[A-Za-z0-9_-]{8}$/.test(value.build)))) return end(400);

    const detail = value.album;
    if (detail !== undefined && (value.kind !== "album" || !detail ||
        Object.keys(detail).some(key => !["operation","status","reason","retries"].includes(key)) ||
        !["load","meet","read"].includes(detail.operation) ||
        !["network","timeout","http","response"].includes(detail.reason) ||
        !Number.isInteger(detail.status) || !(detail.status === 0 || detail.status >= 100 && detail.status <= 599) ||
        !Number.isInteger(detail.retries) || detail.retries < 0 || detail.retries > 3)) return end(400);
    try {
      if (db?.driver === "dynamodb") {
        await db.clientError({created_at:Date.now(),kind:value.kind,retry:Number(value.retry),build:value.build,
          browser:browserFamily(req.headers["user-agent"]??""),line:value.line,column_no:value.column,
          ...(detail ? {operation:detail.operation,status:detail.status,reason:detail.reason,retries:detail.retries} : {})});
        return end(204);
      }
      const result = db.prepare(`INSERT INTO client_errors(created_at,kind,retry,build,browser,line,column_no)
        VALUES(?,?,?,?,?,?,?)`).run(Date.now(), value.kind, Number(value.retry), value.build,
          browserFamily(req.headers["user-agent"] ?? ""), value.line, value.column);
      if (detail) db.prepare("INSERT INTO album_error_details VALUES (?, ?, ?, ?, ?)")
        .run(result.lastInsertRowid, detail.operation, detail.status, detail.reason, detail.retries);
      return end(204);
    } catch (error) {
      record("db", "client_errors", error);
      return end(503);
    }
  };
}
