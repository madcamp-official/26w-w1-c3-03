type Category = "session" | "album" | "achievement" | "account";
export type AlbumFailure = {
  operation: "load" | "meet" | "read";
  status: number;
  reason: "network" | "timeout" | "http" | "response";
  retries: number;
};

export async function requestJson(path: string, category: Category, options?: RequestInit,
  operation?: AlbumFailure["operation"]) {
  // Only album operations are replayable. Reuse the serialized body, including the encounter ID.
  for (let retries = 0; ; retries++) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), operation ? 4000 : 8000);
    let response: Response | undefined;
    try {
      response = await fetch(path, { ...options, signal: controller.signal });
      if (!response.ok && (category !== "account" || response.status >= 500)) {
        throw new Error("Request failed");
      }
      const data = await response.json();
      if (operation && !Array.isArray(data?.entries)) throw new Error("Invalid album");
      return { ok: response.ok, data };
    } catch (error) {
      if (!operation) {
        window.flowBoot?.report(category);
        throw error;
      }
      const status = response?.status ?? 0;
      const reason = controller.signal.aborted ? "timeout" : !response ? "network"
        : !response.ok ? "http" : "response";
      const transient = !response || controller.signal.aborted || status === 408 ||
        status >= 500 || (response.ok && error instanceof TypeError);
      if (!transient || retries >= 3) {
        window.flowBoot?.report("album", undefined, { operation, status, reason, retries });
        throw Object.assign(new Error("Album request failed"), { status });
      }
    } finally {
      window.clearTimeout(timeout);
    }
    await new Promise(resolve => window.setTimeout(resolve, 250 * 2 ** retries));
  }
}
