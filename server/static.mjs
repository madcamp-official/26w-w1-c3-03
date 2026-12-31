import { readFile } from "node:fs/promises";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_STATIC_DIR = fileURLToPath(new URL("../client/dist", import.meta.url));

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function sendText(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}

// npm run build로 만든 화면 파일을 보내준다.
export function createStaticHandler(staticDir = DEFAULT_STATIC_DIR) {
  return async (req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      sendText(res, 404, "Not found");
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(req.url.split("?")[0]);
    } catch {
      sendText(res, 400, "Bad request");
      return;
    }

    const isHome = pathname === "/";
    const filePath = join(staticDir, isHome ? "index.html" : pathname);
    // "../" 등으로 화면 폴더 밖의 파일(DB, 소스 코드)을 읽지 못하게 막는다.
    if (!filePath.startsWith(staticDir + sep)) {
      sendText(res, 404, "Not found");
      return;
    }

    let content;
    try {
      content = await readFile(filePath);
    } catch {
      // 아직 빌드하지 않았다면 서버가 켜져 있다는 것만 알려준다.
      if (isHome) sendText(res, 200, "Campfire server");
      else sendText(res, 404, "Not found");
      return;
    }

    res.writeHead(200, {
      "Content-Type": CONTENT_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream",
      "Content-Length": content.length,
      // assets의 파일 이름은 내용이 바뀌면 달라지므로 오래 저장해도 된다.
      // index.html은 새로 배포한 화면을 바로 받도록 매번 확인하게 한다.
      "Cache-Control": pathname.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    });
    res.end(content);
  };
}
