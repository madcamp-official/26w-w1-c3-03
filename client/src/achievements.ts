import { requestJson } from "./request";
import { createContext, useCallback, useEffect, useRef, useState } from "react";

export const goals = {
  clicks: { title: "냥이와 놀기", unit: "번", levels: [10, 50, 100], detail: "고양이를 직접 눌러 보세요." },
  chats: { title: "대화 나누기", unit: "번", levels: [1, 5, 20], detail: "서로 한마디씩 나눈 방을 세요." },
  wins: { title: "게임 승리", unit: "승", levels: [1, 5, 10], detail: "틱택토나 오목에서 이겨 보세요." },
  spins: { title: "룰렛 돌리기", unit: "번", levels: [1, 10, 30], detail: "룰렛 결과가 나오면 한 번이에요." },
};
export type Goal = keyof typeof goals;
type Action = Exclude<Goal, "chats">;
type Counts = Record<Action, number>;
type Progress = Counts & { source: string };
export const TrackAchievement = createContext<(action: Action) => void>(() => {});
const key = "catline.achievements.v1";
const zero = { clicks: 0, wins: 0, spins: 0 };

function fresh(): Progress {
  const source = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  return { ...zero, source };
}
function readGuest(): Progress | null {
  try {
    const p = JSON.parse(localStorage.getItem(key) ?? "null");
    if (typeof p?.source === "string" && /^[0-9a-f]{32}$/.test(p.source) && [p.clicks, p.wins, p.spins].every(n =>
      Number.isInteger(n) && n >= 0 && n <= 2147483647)) return p;
  } catch { /* Private browsing */ }
  return null;
}

async function upload(owner: string, progress: Progress): Promise<Counts> {
  const { data } = await requestJson("/api/auth/album", "achievement", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "achievements", owner, progress }), keepalive: true,
  });
  return data;
}

export function useAchievements(chats: number) {
  const [initial] = useState(() => readGuest() ?? fresh());
  const [counts, setCounts] = useState<Counts>(initial);
  const [error, setError] = useState(false);
  const [badge, setBadge] = useState("");
  const session = useRef({ owner: "", progress: initial });
  const timer = useRef<number | undefined>(undefined);
  const previous = useRef({ ...counts, chats });
  const silent = useRef(true);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const current = session.current;
    if (!current.owner) return;
    try {
      const totals = await upload(current.owner, current.progress);
      if (session.current === current) {
        setCounts(totals);
        setError(false);
      }
    } catch {
      if (session.current === current) setError(true);
    }
  }, []);

  const reset = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    try { localStorage.removeItem(key); } catch { /* Private browsing */ }
    session.current = { owner: "", progress: fresh() };
    silent.current = true;
    setCounts(zero);
    setBadge("");
    setError(false);
  }, []);

  const sync = useCallback(async (owner: string | null) => {
    const current = session.current;
    if (!owner) {
      if (current.owner) reset();
      else {
        const stored = readGuest();
        if (stored) {
          session.current = { owner: "", progress: stored };
          setCounts(stored);
        }
      }
      return;
    }
    if (owner === current.owner) return flush();
    // Import anonymous progress only once. Signed-in activity gets its own
    // source per tab, so simultaneous tabs do not overwrite each other.
    const guest = current.owner ? fresh() : readGuest() ?? current.progress;
    const active = { owner, progress: guest };
    session.current = active;
    try {
      const totals = await upload(owner, guest);
      if (session.current.owner !== owner) return;
      // Clicks made while signing in remain on the original cumulative source.
      if (session.current === active) {
        silent.current = true;
        session.current = { owner, progress: fresh() };
        setCounts(totals);
      }
      try { localStorage.removeItem(key); } catch { /* Private browsing */ }
      setError(false);
    } catch {
      if (session.current.owner === owner) setError(true);
    }
  }, [flush, reset]);

  const track = useCallback((action: Action) => {
    const { owner } = session.current;
    const progress = (!owner && readGuest()) || session.current.progress;
    const next = { ...progress, [action]: progress[action] + 1 };
    session.current = { owner, progress: next };
    setCounts(c => owner ? { ...c, [action]: c[action] + 1 } : next);
    silent.current = false;
    if (!owner) {
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Private browsing */ }
    } else {
      clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, action === "clicks" ? 400 : 0);
    }
  }, [flush]);

  useEffect(() => {
    function save() { if (timer.current !== undefined) void flush(); }
    function hide() { if (document.hidden) save(); }
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", hide);
      clearTimeout(timer.current);
    };
  }, [flush]);

  useEffect(() => {
    const now = { ...counts, chats };
    if (!silent.current) {
      for (const id of Object.keys(goals) as Goal[]) {
        const level = goals[id].levels.findIndex(n => previous.current[id] < n && now[id] >= n);
        if (level >= 0) setBadge(goals[id].title + " " + (level + 1) + "단계 달성!");
      }
    }
    previous.current = now;
    silent.current = false;
  }, [counts, chats]);
  useEffect(() => {
    if (!badge) return;
    const id = window.setTimeout(() => setBadge(""), 2500);
    return () => clearTimeout(id);
  }, [badge]);

  return { counts: { ...counts, chats }, error, badge, track, sync, reset, flush };
}
