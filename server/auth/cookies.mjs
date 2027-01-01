import { SESSION_COOKIE } from "./config.mjs";
import { AuthError } from "./errors.mjs";

export function readSessionToken(request) {
  const values = (request.headers.cookie ?? "").split(";")
    .map((entry) => {
      const value = entry.trim();
      const separator = value.indexOf("=");
      return [value.slice(0, separator), value.slice(separator + 1)];
    })
    .filter(([name]) => name === SESSION_COOKIE);
  if (values.length !== 1) return null;
  const value = values[0][1];
  return typeof value === "string" && /^[a-zA-Z0-9_-]{43}$/.test(value) ? value : null;
}

export function sessionCookie(token, maxAge, secure) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

export function validateOrigin(request, allowedOrigin) {
  const expected = allowedOrigin ?? `${request.socket.encrypted ? "https" : "http"}://${request.headers.host}`;
  if (request.headers["sec-fetch-site"] === "cross-site"
      || (request.headers.origin !== undefined && request.headers.origin !== expected)) {
    throw new AuthError(403, "ORIGIN_NOT_ALLOWED");
  }
}
