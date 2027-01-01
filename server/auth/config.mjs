// 회원 입력 정책은 이 파일에서 관리한다. 업적·평점 등 미확정 필드는 만들지 않는다.
export const ID_PATTERN = /^[a-zA-Z0-9_-]{3,30}$/;
export const MIN_PASSWORD_LENGTH = 15;
export const MAX_PASSWORD_LENGTH = 128;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = "campfire_session";
export const MAX_JSON_BYTES = 4096;
export const MAX_HASH_JOBS = 4;
export const RATE_WINDOW_MS = 15 * 60 * 1000;
export const RATE_MAX_ATTEMPTS = 30;
