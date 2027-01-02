import titles from "../../server/titles.json";
import { requestJson } from "./request";
import { createContext, useCallback, useEffect, useRef, useState } from "react";

import { goals, secrets, challengeList, titleList } from "../../server/achievementRules.mjs";
export { goals, secrets };
export type Goal = keyof typeof goals;
type Action = Exclude<Goal, "chats">;
export type Secret = keyof typeof secrets;
type Title = keyof typeof titles;
type Event = Action | "loss" | "draw" | "tie" | "explore" | "night" | "perfect";
type Track = (event: Event, menu?: string) => void;

function newRun() {
  return { taps: [] as number[], wins: 0, losses: 0, menu: "", repeats: 0, menus: new Set<string>() };
}

// Streaks belong to one play session. Only completed discoveries are synced.
function discover(run: ReturnType<typeof newRun>, event: Event, menu?: string): Secret | undefined {
  if (event === "clicks") {
    const now = performance.now();
    run.taps = [...run.taps.filter(t => now - t <= 3000), now].slice(-10);
    if (run.taps.length === 10) return "rapid";
  } else if (event === "wins") {
    const rebound = run.losses >= 2;
    run.losses = 0;
    run.wins++;
    if (rebound) return "rebound";
    if (run.wins >= 3) return "streak";
  } else if (event === "loss" || event === "draw" || event === "tie") {
    // 무승부는 연승과 연패를 모두 끊는다. 히든 업적은 틱택토 무승부(draw)만 준다.
    run.wins = 0;
    run.losses = event === "loss" ? run.losses + 1 : 0;
    if (event === "draw") return "draw";
  } else if (event === "spins") {
    run.repeats = menu && menu === run.menu ? run.repeats + 1 : 1;
    run.menu = menu ?? "";
    if (run.repeats >= 3) return "lucky";
    if (menu && run.menus.size < 5) {
      run.menus.add(menu);
      if (run.menus.size === 5) return "buffet";
    }
  } else return event;
}

function titleKey(owner: string) {
  return "catline.title.v1." + (owner ? "user." + owner : "guest");
}
function readTitle(owner: string) {
  try { return localStorage.getItem(titleKey(owner)) as Title | null; }
  catch { return null; }
}

type Counts = Record<Action, number> & { secrets?: Secret[] };
type Progress = Counts & { source: string };
type Session = { owner: string; progress: Progress; guest?: Progress };
export const TrackAchievement = createContext<Track>(() => {});
const key = "catline.achievements.v1";
const zero = { clicks: 0, wins: 0, spins: 0 };

function combine(saved: Counts, added: Counts): Counts {
  return {
    clicks: saved.clicks + added.clicks,
    wins: saved.wins + added.wins,
    spins: saved.spins + added.spins,
    secrets: [...new Set([...(saved.secrets ?? []), ...(added.secrets ?? [])])],
  };
}

function fresh(): Progress {
  const source = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  return { ...zero, source };
}
function readGuest(): Progress | null {
  try {
    const p = JSON.parse(localStorage.getItem(key) ?? "null");
    if (typeof p?.source === "string" && /^[0-9a-f]{32}$/.test(p.source) && [p.clicks, p.wins, p.spins].every(n =>
      Number.isInteger(n) && n >= 0 && n <= 2147483647)) {
      const valid = Array.isArray(p.secrets) ? p.secrets.filter((id: string) => Object.hasOwn(secrets, id)) : [];
      return { ...p, secrets: [...new Set<Secret>(valid)] };
    }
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

export function useAchievements(chats: number, complete: boolean, encounters: number[], meetings = 0) {
  const [initial] = useState(() => readGuest() ?? fresh());
  const [counts, setCounts] = useState<Counts>(initial);
  const [error, setError] = useState(false);
  const [badge, setBadge] = useState("");
  const session = useRef<Session>({ owner: "", progress: initial });
  const run = useRef(newRun());
  const known = useRef(initial.secrets ?? []);
  const [selected, select] = useState(() => readTitle(""));
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      const owner = session.current.owner;
      if (event.key === null || event.key === titleKey(owner)) select(readTitle(owner));
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  function equip(id: Title | null) {
    if (id && !options.some(item => item.id === id && item.earned)) return;
    select(id);
    const key = titleKey(session.current.owner);
    try {
      if (id) localStorage.setItem(key, id);
      else localStorage.removeItem(key);
    } catch { /* Selection still works for this session. */ }
  }
  const timer = useRef<number | undefined>(undefined);
  const challenges = challengeList({ ...counts, chats }, encounters);
  const progressKey = challenges.map(c => Number(c.earned)).join("");
  const previousKey = useRef(progressKey);
  const previous = useRef({ ...counts, chats });
  const previousMeetings = useRef(meetings);
  const localAction = useRef(false);
  const restored = useRef<Counts | null>(null);

  const flush = useCallback(async function flush(): Promise<void> {
    clearTimeout(timer.current);
    timer.current = undefined;
    const current = session.current;
    if (!current.owner) return;
    const { owner, guest } = current;
    try {
      const totals = await upload(owner, guest ?? current.progress);
      if (guest) {
        // Activity during sign-in has its own source. Only award discoveries
        // after comparing them with the imported guest and account records.
        if (session.current.guest !== guest) return;
        const progress = session.current.progress;
        const secrets = progress.secrets?.filter(id => !totals.secrets?.includes(id)) ?? [];
        session.current = { owner, progress: { ...progress, secrets } };
        try { localStorage.removeItem(key); } catch { /* Private browsing */ }
        if (secrets.length) setBadge("히든 업적 · " + titles[secrets[0]]);
        const active = progress.clicks || progress.wins || progress.spins || secrets.length;
        if (active) {
          restored.current = totals;
          localAction.current = !secrets.length;
          const merged = combine(totals, progress);
          known.current = merged.secrets ?? [];
          setCounts(merged);
          return flush();
        }
      } else if (session.current !== current) return;
      known.current = totals.secrets ?? [];
      setCounts(totals);
      setError(false);
    } catch {
      if (session.current === current || (guest && session.current.guest === guest)) setError(true);
    }
  }, []);

  const reset = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    try { localStorage.removeItem(key); } catch { /* Private browsing */ }
    session.current = { owner: "", progress: fresh() };
    restored.current = null;
    localAction.current = false;
    run.current = newRun();
    known.current = [];
    select(readTitle(""));
    setCounts(zero);
    setBadge("");
    setError(false);
  }, []);

  const sync = useCallback(async (owner: string | null) => {
    const current = session.current;
    if (!owner) {
      if (current.owner) reset();
      else {
        select(readTitle(""));
        const stored = readGuest();
        if (stored) {
          localAction.current = false;
          session.current = { owner: "", progress: stored };
          known.current = stored.secrets ?? [];
          setCounts(stored);
        }
      }
      return;
    }
    if (owner === current.owner) {
      select(readTitle(owner));
      return flush();
    }
    // Import anonymous progress only once. Signed-in activity gets its own
    // source per tab, so simultaneous tabs do not overwrite each other.
    const guest = current.owner ? fresh() : readGuest() ?? current.progress;
    clearTimeout(timer.current);
    restored.current = null;
    localAction.current = false;
    run.current = newRun();
    known.current = guest.secrets ?? [];
    select(readTitle(owner));
    setCounts(guest);
    setBadge("");
    session.current = { owner, progress: fresh(), guest };
    return flush();
  }, [flush, reset]);

  const track = useCallback<Track>((event, menu) => {
    const { owner, guest } = session.current;
    const progress = (!owner && readGuest()) || session.current.progress;
    const found = discover(run.current, event, menu);
    const unlock = found && !known.current.includes(found) && !progress.secrets?.includes(found) ? found : undefined;
    const action = event === "clicks" || event === "wins" || event === "spins" ? event : null;
    if (!action && !unlock) return;
    function advance<T extends Counts>(current: T): T {
      const next = { ...current };
      if (action) next[action] += 1;
      if (unlock) next.secrets = [...(current.secrets ?? []), unlock];
      return next;
    }
    const next = advance(progress);
    session.current = { owner, progress: next, guest };
    if (guest) {
      // Retry a failed import on the next activity, keeping the same sources.
      if (error) {
        clearTimeout(timer.current);
        timer.current = window.setTimeout(flush, 400);
      }
      return;
    }
    if (unlock) {
      known.current = [...known.current, unlock];
      setBadge("히든 업적 · " + titles[unlock]);
    }
    setCounts(c => owner ? advance(c) : next);
    localAction.current = !unlock;
    if (!owner) {
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Private browsing */ }
    } else {
      clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, action === "clicks" ? 400 : 0);
    }
  }, [flush, error]);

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
    if (restored.current) {
      previous.current = { ...restored.current, chats };
      previousKey.current = challengeList(previous.current, encounters).map(c => Number(c.earned)).join("");
      restored.current = null;
    }
    // Restoring a snapshot can cross thresholds too. Only play and new
    // encounters can trigger a notification, regardless of response order.
    if (localAction.current || meetings !== previousMeetings.current) {
      for (const id of Object.keys(goals) as Goal[]) {
        const level = goals[id].levels.findIndex(n => previous.current[id] < n && now[id] >= n);
        if (level >= 0) setBadge(goals[id].title + " " + (level + 1) + "단계 달성!");
      }
      const reward = challenges.find((c, i) => c.earned && previousKey.current[i] === "0");
      if (reward) setBadge("도전 달성 · " + titles[reward.id]);
    }
    previousKey.current = progressKey;
    previous.current = now;
    previousMeetings.current = meetings;
    localAction.current = false;
  }, [counts, chats, progressKey, meetings]);
  useEffect(() => {
    if (!badge) return;
    const id = window.setTimeout(() => setBadge(""), 2500);
    return () => clearTimeout(id);
  }, [badge]);

  const options = titleList({ ...counts, chats }, complete, challenges);
  const equipped = options.find(item => item.id === selected && item.earned)?.id;
  return { challenges, options, equipped, equip, counts: { ...counts, chats }, error, badge, track, sync, reset, flush };
}
