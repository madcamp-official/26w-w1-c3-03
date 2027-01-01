import { createChatServer } from "./app.mjs";
import { watchDeployment } from "./services/deployment.mjs";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const environmentFile = fileURLToPath(new URL("./.env", import.meta.url));
if (existsSync(environmentFile)) process.loadEnvFile(environmentFile);

// 루트 package.json을 바꾸지 않고 node server/index.mjs로 실행한다.
const rawPort = process.env.PORT ?? "3000";
const port = Number(rawPort);

if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("PORT는 1~65535 사이의 정수여야 합니다.");
  process.exitCode = 1;
} else {
  const app = await createChatServer();
  const { httpServer } = app;
  watchDeployment(app);

  httpServer.on("error", (error) => {
    console.error("서버 실행 실패:", error.code ?? error.message);
    void app.close().catch(() => { process.exitCode = 1; });
    process.exitCode = 1;
  });

  httpServer.listen(port, () => {
    console.log(`Campfire server listening on port ${port}`);
  });

  // 정상 종료 시 활성 방의 종료 시각까지 저장한 다음 DB를 닫는다.
  const shutdown = () => { void app.close().catch(() => { process.exitCode = 1; }); };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
