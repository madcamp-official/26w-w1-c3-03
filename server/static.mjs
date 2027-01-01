import { readFile } from "node:fs/promises";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gzip } from "node:zlib";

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

// PNG와 WOFF2는 이미 압축된 형식이라 다시 압축해도 줄지 않는다.
const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".svg"]);
const compress = promisify(gzip);

function sendText(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}

function cacheControl(pathname) {
  // assets의 파일 이름은 내용이 바뀌면 달라지므로 오래 저장해도 된다.
  if (pathname.startsWith("/assets/")) return "public, max-age=31536000, immutable";
  // 그림은 이름이 그대로라 한 시간만 저장한다. 저장하지 않으면 미리 받은 그림도 화면을 열 때 다시 받는다.
  if (/^\/(cats|lunch)\//.test(pathname)) return "public, max-age=3600";
  // index.html은 새로 배포한 화면을 바로 받도록 매번 확인하게 한다.
  return "no-cache";
}

export function createAssetCache(maxBytes = 8 * 1024 * 1024, maxEntries = 128) {
  const items = new Map();
  let bytes = 0;
  function remove(key) {
    bytes -= items.get(key).length;
    items.delete(key);
  }
  return {
    get(key) {
      const hit = items.get(key);
      if (hit) {
        items.delete(key);
        items.set(key, hit);
      }
      return hit;
    },
    set(key, value) {
      if (items.has(key)) remove(key);
      if (value.length > maxBytes || maxEntries < 1) return;
      items.set(key, value);
      bytes += value.length;
      while (bytes > maxBytes || items.size > maxEntries) remove(items.keys().next().value);
    },
  };
}

// npm run build로 만든 화면 파일을 보내준다.
export function createStaticHandler(staticDir = DEFAULT_STATIC_DIR) {
  // assets 파일은 내용이 바뀌면 이름도 달라지므로 한 번만 압축해 계속 쓴다.
  const assetsDir = join(staticDir, "assets") + sep;
  const compressedAssets = createAssetCache();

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

    const extension = extname(filePath).toLowerCase();
    const headers = {
      "Content-Type": CONTENT_TYPES[extension] ?? "application/octet-stream",
      "Cache-Control": cacheControl(pathname),
    };
    if (COMPRESSIBLE.has(extension)) {
      // 중간 캐시가 압축을 모르는 브라우저에 압축된 파일을 주지 않게 한다.
      headers.Vary = "Accept-Encoding";
      if (/\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) {
        const cached = compressedAssets.get(filePath);
        content = cached ?? await compress(content);
        if (!cached && filePath.startsWith(assetsDir)) compressedAssets.set(filePath, content);
        headers["Content-Encoding"] = "gzip";
      }
    }
    headers["Content-Length"] = content.length;
    res.writeHead(200, headers);
    res.end(content);
  };
}
