import { createChatServer } from "./app.mjs";
import { watchDeployment } from "./services/deployment.mjs";

// 루트 package.json을 바꾸지 않고 node server/index.mjs로 실행한다.
const rawPort = process.env.PORT ?? "3000";
const port = Number(rawPort);

if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("PORT는 1~65535 사이의 정수여야 합니다.");
  process.exitCode = 1;
} else {
  const app = createChatServer();
  const { httpServer, io, store } = app;
  watchDeployment(app);

  httpServer.on("error", (error) => {
    console.error("서버 실행 실패:", error.code ?? error.message);
    io.close();
    store.close();
    process.exitCode = 1;
  });

  httpServer.listen(port, () => {
    console.log(`Campfire server listening on port ${port}`);
  });

  // 정상 종료 시 활성 방의 종료 시각까지 저장한 다음 DB를 닫는다.
  const shutdown = () => io.close();
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
