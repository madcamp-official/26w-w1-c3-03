import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const grace = 48 * 3600 * 1000;

// 같은 파일시스템에서 새 파일을 먼저 옮기고 마지막에 index.html을 한 번에 교체한다.
export function publishClient(root, now = Date.now()) {
  const next = join(root, "dist.next");
  const live = join(root, "dist");
  const ledger = join(root, ".retired-assets.json");
  const files = readdirSync(next, { recursive: true, withFileTypes: true });
  const assets = new Set(readdirSync(join(next, "assets")));
  const html = readFileSync(join(next, "index.html"), "utf8");
  const refs = [...html.matchAll(/(?:src|href)="\/assets\/([^"/]+)"/g)];
  if (!refs.some(([, name]) => name.endsWith(".js")) || refs.some(([, name]) => !assets.has(name))) {
    throw new Error("Incomplete client build");
  }
  const retired = new Map(existsSync(ledger) ? JSON.parse(readFileSync(ledger, "utf8")) : []);
  for (const file of files) {
    if (!file.isFile()) continue;
    const src = join(file.parentPath, file.name);
    if (src === join(next, "index.html")) continue;
    const dest = join(live, relative(next, file.parentPath));
    mkdirSync(dest, { recursive: true });
    renameSync(src, join(dest, file.name));
  }
  renameSync(join(next, "index.html"), join(live, "index.html"));

  // 이전 빌드가 오래됐더라도 보존 시간은 교체된 시점부터 센다.
  for (const file of readdirSync(join(live, "assets"), { withFileTypes: true })) {
    if (!file.isFile()) continue;
    const name = file.name;
    if (assets.has(name)) retired.delete(name);
    else if (!retired.has(name)) retired.set(name, now);
    else if (now - retired.get(name) >= grace) {
      unlinkSync(join(live, "assets", name));
      retired.delete(name);
    }
  }
  writeFileSync(ledger + ".tmp", JSON.stringify([...retired]));
  renameSync(ledger + ".tmp", ledger);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  publishClient(resolve("client"));
}
