type Category = "session" | "album" | "achievement" | "account";

export async function requestJson(path: string, category: Category, options?: RequestInit) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(path, { ...options, signal: controller.signal });
    const data = await response.json();
    if (!response.ok && (category !== "account" || response.status >= 500)) {
      throw new Error("Request failed");
    }
    return { ok: response.ok, data };
  } catch (error) {
    window.flowBoot?.report(category);
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}
