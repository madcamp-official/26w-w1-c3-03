import { useCallback, useEffect, useRef, useState } from "react";
import { requestJson } from "./request";
import catalog from "../../server/catalog.json";
import { useCloset } from "./closet";
import { useAchievements } from "./achievements";

type Entry = { first: number; count: number; unread: boolean };
type Album = Array<Entry | null>;
const key = "catline.album.v1";
const empty = (): Album => catalog.cats.map(() => null);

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

function sessionChanged(error: unknown) {
  return error instanceof Error && "status" in error && (error.status === 401 || error.status === 409);
}

async function requestAlbum(owner: string, change: { action: "load"; guest: Album } |
  { action: "meet" | "read"; cat: number }): Promise<Album> {
  const requestId = change.action === "meet"
    ? Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("")
    : undefined;
  const { data } = await requestJson("/api/auth/album", "album", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ owner, ...change, requestId }), keepalive: true,
  }, change.action);
  return data.entries;
}

export function useAlbum(matched: boolean, pair: number) {
  const [entries, setEntries] = useState(loadGuest);
  const [meetings, setMeetings] = useState(0);
  const achievements = useAchievements(entries.reduce((n, e) => n + (e?.count ?? 0), 0), entries.length > 0 && entries.every(e => !!e?.count),
    entries.map(e => e?.count ?? 0), meetings);
  const { sync, reset, flush } = achievements;
  const [username, setUsername] = useState<string | null>(null);
  const [isAdmin, setAdmin] = useState(false);
  const [sessionId, setSessionId] = useState<string>();
  const [loadedOwner, setLoadedOwner] = useState<string | null>(null);
  const closet = useCloset(sessionId ? username : null, achievements);
  const [busy, setBusy] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const recorded = useRef(false);
  const revision = useRef(0);
  const edits = useRef(0);
  const owner = useRef<string | null>(null);
  const pending = useRef(Promise.resolve());
  const channel = useRef<BroadcastChannel | null>(null);
  const guest = useRef(entries);

  const forgetAccount = useCallback(() => {
    owner.current = null;
    setLoadedOwner(null);
    ++edits.current;
    setUsername(null);
    setAdmin(false);
    setSessionId(undefined);
    setEntries(empty());
  }, []);

  const refresh = useCallback(async (sessionReady?: () => void) => {
    // Only a newer refresh or logout can take ownership of the loading indicator.
    const current = ++revision.current;
    setBusy(true);
    try {
      for (let check = 0; check < 2; check++) {
        if (current !== revision.current) return;
        const { data: session } = await requestJson("/api/auth/me", "session");
        if (current !== revision.current) return;
        if (owner.current !== session.username) forgetAccount();
        owner.current = session.username;
        setUsername(session.username);
        setAdmin(session.isAdmin === true);
        setSessionId(session.sessionId);
        // 홈은 먼저 열고, 옷장은 저장된 조합과 업적을 모두 읽은 뒤 처음 표시한다.
        const progress = sync(session.username);
        setBusy(false);
        setSyncing(!!session.username);
        sessionReady?.();
        sessionReady = undefined;
        if (!session.username) {
          setEntries(guest.current);
          break;
        }
        // A read receipt may have been queued while /me was in flight.
        const beforeLoad = edits.current;
        await pending.current;
        if (current !== revision.current) return;
        try {
          const saved = await requestAlbum(session.username, { action: "load", guest: guest.current });
          if (current !== revision.current) return;
          guest.current = empty();
          clearGuest();
          if (beforeLoad === edits.current) setEntries(saved);
          break;
        } catch (error) {
          if (current !== revision.current) return;
          if (!sessionChanged(error)) throw error;
          forgetAccount();
          setBusy(true);
          if (check > 0) throw error;
        } finally {
          void progress.then(() => {
            if (current === revision.current && owner.current === session.username) setLoadedOwner(session.username);
          });
        }
      }
      setError("");
    } catch {
      if (current === revision.current) setError("계정 정보를 불러오지 못했어요. 새로고침해 주세요.");
    } finally {
      if (current === revision.current) {
        setBusy(false);
        setSyncing(false);
      }
      sessionReady?.();
    }
  }, [sync, forgetAccount]);

  useEffect(() => {
    void refresh();
    let bus: BroadcastChannel | null = null;
    try { bus = new BroadcastChannel("catline.session"); } catch { /* 제한된 브라우저는 탭 복귀 시 동기화 */ }
    channel.current = bus;
    function reload() {
      forgetAccount();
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
  }, [refresh, forgetAccount]);

  async function login() {
    await new Promise<void>(resolve => { void refresh(resolve); });
    channel.current?.postMessage("login");
  }

  async function logout() {
    ++revision.current;
    setSyncing(false);
    setBusy(true);
    try {
      await Promise.all([pending.current, flush()]);
      const response = await requestJson("/api/auth/logout", "account", {
        method: "POST", headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) throw new Error();
      ++revision.current;
      forgetAccount();
      reset();
      clearGuest();
      guest.current = empty();
      setEntries(guest.current);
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
    if (action === "meet") setMeetings(n => n + 1);
    if (!username) {
      guest.current = updated;
      try { localStorage.setItem(key, JSON.stringify(updated)); } catch { /* Current tab only. */ }
      return;
    }
    // Serialize encounters and read receipts so a slow response cannot undo a later edit.
    const current = ++edits.current;
    pending.current = pending.current.then(async () => {
      if (owner.current !== username) return;
      const saved = await requestAlbum(username, { action, cat });
      if (current === edits.current && owner.current === username) setEntries(saved);
    }).catch(error => {
      if (owner.current !== username) return;
      if (sessionChanged(error)) {
        forgetAccount();
        // Do not await a refresh inside the write queue: it waits for this queue to settle.
        void refresh();
      } else {
        setError("도감 변경을 저장하지 못했어요. 연결을 확인해 주세요.");
      }
    });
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
    username, isAdmin, sessionId, busy, syncing, error, login, logout, refresh, achievements, closet,
    closetReady: closet.ready && loadedOwner === username };
}
