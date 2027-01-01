import { statSync, writeFileSync } from "node:fs";
import { matchWaitingUsers } from "./matching.mjs";

// 배포 스크립트가 파일을 주기적으로 갱신하는 동안에만 새 방 생성을 보류한다.
export function watchDeployment(app, marker = new URL("../../.campfire-drain", import.meta.url)) {
  const { state, httpServer } = app;
  let lastStatus;
  function check() {
    try {
      const file = statSync(marker, { throwIfNoEntry: false });
      if (file && Date.now() - file.mtimeMs < 20000) {
        const status = state.rooms.size ? "busy" : "ready";
        if (lastStatus !== status || !file.size) {
          writeFileSync(marker, status, { flag: "r+" });
          lastStatus = status;
        }
        state.draining = true;
        return;
      }
    } catch (error) {
      if (error.code !== "ENOENT") console.error("배포 상태 확인 실패", error.code);
    }
    lastStatus = undefined;
    if (state.draining) {
      state.draining = false;
      matchWaitingUsers(app);
    }
  }
  const timer = setInterval(check, 1000);
  timer.unref();
  httpServer.once("close", () => clearInterval(timer));
  return check;
}
