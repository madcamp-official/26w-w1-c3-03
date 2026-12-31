const STORAGE_KEY = "campfire.clientId";

// 서버가 받는 형식(UUID v4)과 같아야 한다. 다르면 서버가 연결을 거절한다.
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// 브라우저 저장소를 쓸 수 없을 때, 새로고침 전까지만 쓰는 ID
let temporaryId = "";

// crypto.randomUUID()는 HTTPS나 localhost에서만 쓸 수 있어서 직접 만든다.
function createUuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // 버전 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // UUID 표준 형식
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return [
    hex.slice(0, 4),
    hex.slice(4, 6),
    hex.slice(6, 8),
    hex.slice(8, 10),
    hex.slice(10),
  ]
    .map((part) => part.join(""))
    .join("-");
}

// 이 브라우저의 ID를 돌려준다. 없거나 형식이 잘못됐으면 새로 만들어 보관한다.
export function getClientId() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && UUID_V4.test(saved)) return saved;
    const created = createUuid();
    localStorage.setItem(STORAGE_KEY, created);
    return created;
  } catch {
    temporaryId ||= createUuid();
    return temporaryId;
  }
}
