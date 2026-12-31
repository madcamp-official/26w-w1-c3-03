import { createHash, randomUUID } from "node:crypto";

// 브라우저는 crypto.randomUUID()로 만든 UUID를 보관하고 auth.clientId로 보낸다.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assignClientIdentity(socket, next) {
  const clientId = socket.handshake.auth?.clientId;
  if (clientId !== undefined && (typeof clientId !== "string" || !UUID_PATTERN.test(clientId))) {
    next(new Error("INVALID_CLIENT_ID"));
    return;
  }

  // 기존 프론트와의 호환을 위해 미전달 시 연결별 임시 ID를 사용한다.
  // 이 경우 같은 브라우저의 다음 연결과 연관 지을 수는 없다.
  const value = clientId ?? randomUUID();
  socket.data.clientIdHash = createHash("sha256").update(value.toLowerCase()).digest("hex");
  next();
}
