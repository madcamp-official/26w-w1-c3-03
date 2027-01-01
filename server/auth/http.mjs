import { MAX_JSON_BYTES } from "./config.mjs";
import { AuthError } from "./errors.mjs";
import { readSessionToken, sessionCookie, validateOrigin } from "./cookies.mjs";
import { hashSessionToken } from "./service.mjs";
import { createAuthRateLimiter } from "./rate-limit.mjs";

function readJson(request) {
  const type = request.headers["content-type"];
  if (typeof type !== "string" || type.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new AuthError(415, "JSON_REQUIRED");
  }
  if (Number(request.headers["content-length"]) > MAX_JSON_BYTES) throw new AuthError(413, "BODY_TOO_LARGE");
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let exceeded = false;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_JSON_BYTES) {
        if (!exceeded) reject(new AuthError(413, "BODY_TOO_LARGE"));
        exceeded = true;
        chunks.length = 0;
      } else if (!exceeded) chunks.push(chunk);
    });
    request.on("end", () => {
      if (exceeded) return;
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
        resolve(JSON.parse(text));
      } catch {
        reject(new AuthError(400, "INVALID_JSON"));
      }
    });
    request.on("error", () => reject(new AuthError(400, "INVALID_REQUEST")));
    request.on("aborted", () => reject(new AuthError(400, "INVALID_REQUEST")));
  });
}

function send(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(status === 204 ? undefined : JSON.stringify(body));
}

export function createAuthHandler(service, {
  now = Date.now,
  logger = console,
  allowedOrigin,
  secureCookies = process.env.NODE_ENV === "production" || allowedOrigin?.startsWith("https://") === true,
  rateMaxAttempts,
  rateWindowMs,
  onSessionRevoked = () => {},
} = {}) {
  if (allowedOrigin !== undefined) {
    const parsed = new URL(allowedOrigin);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.origin !== allowedOrigin) {
      throw new Error("AUTH_ORIGIN must be an http(s) origin without a path");
    }
  }
  const limit = createAuthRateLimiter({ now, maxAttempts: rateMaxAttempts, windowMs: rateWindowMs });
  const methods = new Map([
    ["/api/auth/signup", "POST"], ["/api/auth/login", "POST"],
    ["/api/auth/logout", "POST"], ["/api/auth/me", "GET"],
  ]);
  return async (request, response) => {
    try {
      const path = request.url.split("?")[0];
      const method = methods.get(path);
      if (!method) throw new AuthError(404, "NOT_FOUND");
      if (request.method !== method) {
        response.setHeader("Allow", method);
        throw new AuthError(405, "METHOD_NOT_ALLOWED");
      }
      const token = readSessionToken(request);
      if (method === "POST") validateOrigin(request, allowedOrigin);

      if (path === "/api/auth/me") {
        const session = service.getSession(token);
        if (!session) throw new AuthError(401, "UNAUTHORIZED");
        send(response, 200, { ok: true, user: session.user });
      } else if (path === "/api/auth/logout") {
        service.logout(token);
        if (token) onSessionRevoked(hashSessionToken(token));
        response.setHeader("Set-Cookie", sessionCookie("", 0, secureCookies));
        request.resume();
        send(response, 204);
      } else {
        limit(request.socket.remoteAddress ?? "unknown");
        const body = await readJson(request);
        if (path === "/api/auth/signup") {
          const user = await service.signup(body);
          send(response, 201, { ok: true, user });
        } else {
          const result = await service.login(body, token);
          if (token) onSessionRevoked(hashSessionToken(token));
          const maxAge = Math.max(0, Math.floor((result.expiresAt - now()) / 1000));
          response.setHeader("Set-Cookie", sessionCookie(result.token, maxAge, secureCookies));
          send(response, 200, { ok: true, user: result.user });
        }
      }
    } catch (error) {
      request.resume();
      if (response.destroyed || response.writableEnded) return;
      if (error instanceof AuthError) {
        if (error.retryAfter) response.setHeader("Retry-After", error.retryAfter);
        if (error.status === 413) response.setHeader("Connection", "close");
        send(response, error.status, { ok: false, error: { code: error.code } });
      } else {
        const code = typeof error.code === "string" && /^[A-Z0-9_]+$/.test(error.code) ? error.code : "UNKNOWN";
        logger.error(`[auth] request failed (${code})`);
        const unavailable = code.startsWith("ERR_SQLITE") || code.startsWith("SQLITE_");
        send(response, unavailable ? 503 : 500, { ok: false, error: { code: unavailable ? "AUTH_UNAVAILABLE" : "INTERNAL_ERROR" } });
      }
    }
  };
}
