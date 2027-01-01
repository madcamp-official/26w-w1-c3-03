import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { USER_STATUS } from "../state.mjs";
import { startServer, connectClient } from "./helpers.mjs";

// 테스트용 화면 폴더를 만든다. 폴더 밖에는 노출되면 안 되는 파일을 둔다.
async function createStaticDir(t) {
  const root = await mkdtemp(join(tmpdir(), "campfire-static-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const staticDir = join(root, "dist");
  await mkdir(join(staticDir, "assets"), { recursive: true });
  await writeFile(join(staticDir, "index.html"), "<h1>home</h1>");
  await writeFile(join(staticDir, "assets", "app.js"), "console.log(1)");
  await mkdir(join(staticDir, "lunch"));
  await writeFile(join(staticDir, "lunch", "pin.svg"), "<svg/>");
  await writeFile(join(root, "secret.txt"), "secret");
  return staticDir;
}

// fetch는 "../"를 미리 정리하므로, 경로를 그대로 보내기 위해 http.request를 쓴다.
function getRaw(url, path, method = "GET") {
  return new Promise((resolve, reject) => {
    const { hostname, port } = new URL(url);
    const req = request({ hostname, port, path, method, agent: false }, async (res) => {
      let body = "";
      for await (const chunk of res) body += chunk;
      resolve({ status: res.statusCode, headers: res.headers, body });
    });
    req.on("error", reject);
    req.end();
  });
}

test("빌드된 화면 파일을 보내준다", { timeout: 5000 }, async (t) => {
  const { url } = await startServer(t, { staticDir: await createStaticDir(t) });

  const home = await getRaw(url, "/?from=test");
  assert.equal(home.status, 200);
  assert.equal(home.body, "<h1>home</h1>");
  assert.match(home.headers["content-type"], /^text\/html/);
  assert.equal(home.headers["cache-control"], "no-cache");

  const script = await getRaw(url, "/assets/app.js");
  assert.equal(script.status, 200);
  assert.equal(script.body, "console.log(1)");
  assert.match(script.headers["content-type"], /^text\/javascript/);
  assert.match(script.headers["cache-control"], /immutable/);

  const image = await getRaw(url, "/lunch/pin.svg");
  assert.equal(image.headers["content-type"], "image/svg+xml");
  assert.equal(image.headers["cache-control"], "public, max-age=3600");
});

test("화면 폴더 밖의 파일과 없는 파일은 보내지 않는다", { timeout: 5000 }, async (t) => {
  const { url } = await startServer(t, { staticDir: await createStaticDir(t) });

  for (const path of [
    "/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/..%5csecret.txt",
    "/assets/../../secret.txt", "/missing.js", "/assets", "/%00",
  ]) {
    const response = await getRaw(url, path);
    assert.equal(response.status, 404, path);
    assert.doesNotMatch(response.body, /secret/, path);
  }
  assert.equal((await getRaw(url, "/%")).status, 400);
  assert.equal((await getRaw(url, "/", "POST")).status, 404);
});

test("빌드하지 않아도 HTTP 서버가 실행된다", { timeout: 5000 }, async (t) => {
  const { url } = await startServer(t, { staticDir: join(tmpdir(), "campfire-no-build") });
  const response = await fetch(url, { headers: { Connection: "close" } });

  assert.equal(response.status, 200);
  assert.equal(await response.text(), "Campfire server");
});

test("두 연결을 별도 사용자로 등록한다", { timeout: 5000 }, async (t) => {
  const { url, state } = await startServer(t);
  const [first, second] = await Promise.all([
    connectClient(t, url),
    connectClient(t, url),
  ]);

  assert.notEqual(first.id, second.id);
  assert.equal(state.users.size, 2);
  for (const client of [first, second]) {
    assert.deepEqual(state.users.get(client.id), {
      status: USER_STATUS.IDLE,
      roomId: null,
    });
  }
});

test("연결이 끊기면 사용자를 제거한다", { timeout: 5000 }, async (t) => {
  const { url, io, state } = await startServer(t);
  const client = await connectClient(t, url);
  const userId = client.id;
  const disconnected = once(io.sockets.sockets.get(userId), "disconnect");

  client.disconnect();
  await disconnected;

  assert.equal(state.users.has(userId), false);
  assert.equal(io.sockets.sockets.size, 0);
});
