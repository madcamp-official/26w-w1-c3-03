import { useCallback, useEffect, useRef, useState } from "react";
import catalog from "../../server/catalog.json";
import { useAchievements } from "./achievements";

type Entry = { first: number; count: number; unread: boolean };
type Album = Array<Entry | null>;
const key = "catline.album.v1";
const empty = (): Album => catalog.cats.map(() => null);

async function loadJson(path: string, options?: RequestInit) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(path, { ...options, signal: controller.signal });
    if (!response.ok) throw new Error("Request failed");
    return await response.json();
  } catch (error) {
    window.flowBoot?.report(path === "/api/auth/me" ? "session" : "album");
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

function loadGuest(): Album {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
    return catalog.cats.map((_, i) => {
      const e = saved?.[i];
      return Number.isSafeInteger(e?.first) && e.first >= 0 && e.first <= 8640000000000000 &&
        Number.isInteger(e.count) && e.count > 0 && e.count <= 2147483647
        ? { first: e.first, count: e.count, unread: !!e.unread } : null;
    });
  } catch { return empty(); }
}

function clearGuest() {
  try { localStorage.removeItem(key); } catch { /* Storage may be disabled. */ }
}

async function requestAlbum(owner: string, change: { action: "load"; guest: Album } |
  { action: "meet" | "read"; cat: number }): Promise<Album> {
  const response = await loadJson("/api/auth/album", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ owner, ...change }), keepalive: true,
  });
  return response.entries;
}

export function useAlbum(matched: boolean, pair: number) {
  const [entries, setEntries] = useState(loadGuest);
  const achievements = useAchievements(entries.reduce((n, e) => n + (e?.count ?? 0), 0));
  const { sync, reset, flush } = achievements;
  const [username, setUsername] = useState<string | null>(null);
  const [isAdmin, setAdmin] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const recorded = useRef(false);
  const revision = useRef(0);
  const pending = useRef(Promise.resolve());
  const channel = useRef<BroadcastChannel | null>(null);
  const guest = useRef(entries);

  const refresh = useCallback(async () => {
    const current = ++revision.current;
    setBusy(true);
    try {
      await pending.current;
      const session = await loadJson("/api/auth/me");
      if (current !== revision.current) return;
      setUsername(session.username);
      setAdmin(session.isAdmin === true);
      if (session.username) {
        const [saved] = await Promise.all([
          requestAlbum(session.username, { action: "load", guest: guest.current }),
          sync(session.username),
        ]);
        if (current !== revision.current) return;
        guest.current = empty();
        clearGuest();
        setEntries(saved);
      } else {
        await sync(null);
        setEntries(guest.current);
      }
      setError("");
    } catch {
      if (current === revision.current) setError("계정 정보를 불러오지 못했어요. 새로고침해 주세요.");
    } finally {
      if (current === revision.current) setBusy(false);
    }
  }, [sync]);

  useEffect(() => {
    void refresh();
    let bus: BroadcastChannel | null = null;
    try { bus = new BroadcastChannel("catline.session"); } catch { /* 제한된 브라우저는 탭 복귀 시 동기화 */ }
    channel.current = bus;
    function reload() {
      guest.current = loadGuest();
      setEntries(guest.current);
      void refresh();
    }
    function restore(event: PageTransitionEvent) { if (event.persisted) reload(); }
    function storage(event: StorageEvent) {
      if (event.key !== key) return;
      guest.current = loadGuest();
      if (!event.newValue) return;
      void refresh();
    }
    // Recheck the cookie when returning from another tab, including browsers
    // where BroadcastChannel isn't available or a session expired in the background.
    function resume() {
      if (document.visibilityState === "visible") void refresh();
    }
    bus?.addEventListener("message", reload);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", restore);
    window.addEventListener("storage", storage);
    return () => {
      ++revision.current;
      bus?.close();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("storage", storage);
    };
  }, [refresh]);

  async function login() {
    await refresh();
    channel.current?.postMessage("login");
  }

  async function logout() {
    setBusy(true);
    try {
      await Promise.all([pending.current, flush()]);
      const response = await fetch("/api/auth/logout", {
        method: "POST", headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) throw new Error();
      ++revision.current;
      reset();
      clearGuest();
      guest.current = empty();
      setEntries(guest.current);
      setUsername(null);
      setAdmin(false);
      setError("");
      channel.current?.postMessage("logout");
    } catch {
      setError("로그아웃하지 못했어요. 다시 시도해 주세요.");
    } finally { setBusy(false); }
  }

  function change(action: "read" | "meet", cat: number) {
    const first = Date.now();
    const updated = entries.map((entry, i) => {
      if (i !== cat) return entry;
      if (action === "read") return entry && { ...entry, unread: false };
      return entry ? { ...entry, count: entry.count + 1 } : { first, count: 1, unread: true };
    });
    setEntries(updated);
    if (!username) {
      guest.current = updated;
      try { localStorage.setItem(key, JSON.stringify(updated)); } catch { /* Current tab only. */ }
      return;
    }
    // Serialize encounters and read receipts so a slow response cannot undo a later edit.
    const current = ++revision.current;
    pending.current = pending.current.then(async () => {
      const saved = await requestAlbum(username, { action, cat });
      if (current === revision.current) setEntries(saved);
    }).catch(() => setError("도감 변경을 저장하지 못했어요. 연결을 확인해 주세요."));
  }

  useEffect(() => {
    if (!matched) recorded.current = false;
    else if (!busy && !recorded.current) {
      recorded.current = true;
      change("meet", pair);
    }
  }, [matched, pair, busy, entries, username]);

  function markRead(index: number) {
    if (entries[index]?.unread) change("read", index);
  }
  return { entries, markRead, count: entries.filter(Boolean).length, fresh: entries.findIndex(e => e?.unread),
    username, isAdmin, busy, error, login, logout, achievements };
}
