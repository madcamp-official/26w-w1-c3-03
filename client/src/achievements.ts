import titles from "../../server/titles.json";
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
export const secrets = {
  explore: ["네 친구가 숨어 있어요.", "한 화면에서 업적 아이콘 4개 모두 누르기"],
  rapid: ["고양이에게 장난을 걸어 봐요.", "3초 안에 고양이 10번 누르기"],
  night: ["모두가 잠든 시간에 만나요.", "새벽 2시부터 5시 전에 접속하기"],
  draw: ["둘 다 잘하면 이길 수 없어요.", "틱택토에서 무승부 만들기"],
  lucky: ["룰렛이 같은 답을 고집하네요.", "같은 룰렛 결과 3번 연속 뽑기"],
  perfect: ["같은 마음이 다섯 번 이어지면?", "텔레파시 게임 5문제 모두 일치하기"],
  streak: ["한 번의 승리로는 부족해요.", "오목·틱택토에서 3연승하기"],
};
export type Secret = keyof typeof secrets;
type Title = keyof typeof titles;
type Event = Action | "loss" | "draw" | "explore" | "night" | "perfect";
type Track = (event: Event, menu?: string) => void;

function titleList(counts: Counts & { chats: number }, complete: boolean) {
  const regular = [
    ["first", "첫 대화 나누기", counts.chats >= 1],
    ["social", "대화 5번 나누기", counts.chats >= 5],
    ["talk", "대화 10번 나누기", counts.chats >= 10],
    ["radio", "대화 20번 나누기", counts.chats >= 20],
    ["paw", "고양이 10번 누르기", counts.clicks >= 10],
    ["cat", "고양이 100번 누르기", counts.clicks >= 100],
    ["purr", "고양이 300번 누르기", counts.clicks >= 300],
    ["rookie", "오목이나 틱택토에서 첫 승리", counts.wins >= 1],
    ["master", "오목·틱택토 합계 10승", counts.wins >= 10],
    ["champ", "오목·틱택토 합계 30승", counts.wins >= 30],
    ["taster", "룰렛 10번 돌리기", counts.spins >= 10],
    ["chef", "룰렛 30번 돌리기", counts.spins >= 30],
    ["allround", "기본 업적 12단계 모두 달성", (Object.keys(goals) as Goal[]).every(id =>
      counts[id] >= Math.max(...goals[id].levels))],
    ["collector", "고양이 도감 완성하기", complete],
  ] as const;
  return [
    ...regular.map(([id, detail, earned]) => ({ id, detail, earned })),
    ...(Object.keys(secrets) as Secret[]).map(id => ({
      id, detail: secrets[id][1], earned: !!counts.secrets?.includes(id),
    })),
  ];
}

function newRun() {
  return { taps: [] as number[], wins: 0, menu: "", repeats: 0 };
}

// Streaks belong to one play session. Only completed discoveries are synced.
function discover(run: ReturnType<typeof newRun>, event: Event, menu?: string): Secret | undefined {
  if (event === "clicks") {
    const now = performance.now();
    run.taps = [...run.taps.filter(t => now - t <= 3000), now].slice(-10);
    if (run.taps.length === 10) return "rapid";
  } else if (event === "wins") {
    if (++run.wins >= 3) return "streak";
  } else if (event === "loss" || event === "draw") {
    run.wins = 0;
    if (event === "draw") return "draw";
  } else if (event === "spins") {
    run.repeats = menu && menu === run.menu ? run.repeats + 1 : 1;
    run.menu = menu ?? "";
    if (run.repeats >= 3) return "lucky";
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
export const TrackAchievement = createContext<Track>(() => {});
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

export function useAchievements(chats: number, complete: boolean) {
  const [initial] = useState(() => readGuest() ?? fresh());
  const [counts, setCounts] = useState<Counts>(initial);
  const [error, setError] = useState(false);
  const [badge, setBadge] = useState("");
  const session = useRef({ owner: "", progress: initial });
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
        known.current = totals.secrets ?? [];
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
    run.current = newRun();
    known.current = guest.secrets ?? [];
    select(readTitle(owner));
    setCounts(guest);
    const active = { owner, progress: guest };
    session.current = active;
    try {
      const totals = await upload(owner, guest);
      if (session.current.owner !== owner) return;
      // Clicks made while signing in remain on the original cumulative source.
      if (session.current === active) {
        silent.current = true;
        session.current = { owner, progress: fresh() };
        known.current = totals.secrets ?? [];
        setCounts(totals);
      }
      try { localStorage.removeItem(key); } catch { /* Private browsing */ }
      setError(false);
    } catch {
      if (session.current.owner === owner) setError(true);
    }
  }, [flush, reset]);

  const track = useCallback<Track>((event, menu) => {
    const { owner } = session.current;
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
    if (unlock) {
      known.current = [...known.current, unlock];
      setBadge("히든 업적 · " + titles[unlock]);
    }
    session.current = { owner, progress: next };
    setCounts(c => owner ? advance(c) : next);
    silent.current = !!unlock;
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

  const options = titleList({ ...counts, chats }, complete);
  const equipped = options.find(item => item.id === selected && item.earned)?.id;
  return { options, equipped, equip, counts: { ...counts, chats }, error, badge, track, sync, reset, flush };
}
