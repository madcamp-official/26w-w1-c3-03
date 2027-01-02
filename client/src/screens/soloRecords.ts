import { useEffect } from "react";
import { requestJson } from "../request";

// 홈에서 혼자 하는 게임의 목록과 최고 기록. 기록은 이 브라우저에 저장하고, 랭킹은 판이 끝날 때 따로 올린다.
export const soloKinds = ["tic", "gomoku", "baseball", "word", "darts", "yacht"] as const;
export type SoloKind = typeof soloKinds[number];

const units: Record<SoloKind, "판" | "점" | "시간"> = {
  tic: "판", gomoku: "판", baseball: "시간", word: "시간", darts: "점", yacht: "점",
};
export const goals: Record<SoloKind, string> = {
  tic: "질 때까지 몇 판 이길까?",
  gomoku: "질 때까지 몇 판 이길까?",
  baseball: "숫자 3개를 빨리 맞히기",
  word: "자음·모음으로 빨리 맞히기",
  darts: "9발 던져 점수 모으기",
  yacht: "족보 12개로 점수 모으기",
};

export const isTimed = (kind: SoloKind) => units[kind] === "시간";

const KEY = "campfire.solo";
type Records = Partial<Record<SoloKind, number>>;
let records = load();
const listeners = new Set<() => void>();
export function subscribeRecords(update: () => void) {
  listeners.add(update);
  return () => { listeners.delete(update); };
}

function load(): Records {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return Object.fromEntries(soloKinds.filter(kind => Number.isFinite(saved?.[kind]) && saved[kind] > 0)
      .map(kind => [kind, saved[kind]]));
  } catch { return {}; }
}

export const bestRecord = (kind: SoloKind): number | undefined => records[kind];

// 시간은 짧을수록, 나머지는 높을수록 좋은 기록이다. 새 최고 기록이면 true를 돌려준다.
export function saveRecord(kind: SoloKind, value: number) {
  const best = records[kind];
  const better = best === undefined ? value > 0 : isTimed(kind) ? value < best : value > best;
  if (!better) return false;
  records = { ...records, [kind]: value };
  listeners.forEach(update => update());
  try { localStorage.setItem(KEY, JSON.stringify(records)); } catch { /* 저장할 수 없으면 새로고침 전까지만 쓴다. */ }
  return true;
}

export function formatTime(ms: number) {
  const tenths = Math.floor(ms / 100);
  const minutes = Math.floor(tenths / 600);
  return (minutes ? minutes + "분 " : "") + (tenths % 600 / 10).toFixed(1) + "초";
}

export function formatRecord(kind: SoloKind, value: number) {
  return isTimed(kind) ? formatTime(value) : value + units[kind];
}

// 숫자야구와 단어 맞추기의 랭킹이 생기기 전에 이 브라우저에 남은 최고 기록. 누구의 기록인지 모르므로 한 번만 떼어 두고,
// 처음 로그인한 회원의 기록으로 올린 뒤 지운다. 그 뒤의 기록은 판이 끝날 때 올리므로 여기에 넣지 않는다.
const PAST = "campfire.solo.past";
try {
  if (localStorage.getItem(PAST) === null) localStorage.setItem(PAST, JSON.stringify({ baseball: records.baseball, word: records.word }));
} catch { /* 저장할 수 없으면 이전 기록도 없다. */ }

export async function registerPastRecords() {
  try {
    for (const game of ["baseball", "word"] as const) {
      const { [game]: time, ...rest } = JSON.parse(localStorage.getItem(PAST) ?? "{}");
      if (!time) continue;
      const { ok } = await requestJson("/api/auth/ranking", "account", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ game, scores: [time] }),
      });
      if (ok) localStorage.setItem(PAST, JSON.stringify(rest));
    }
  } catch { /* 남은 기록은 다음에 열 때 다시 올린다. */ }
}

// 판이 시작될 때마다 서버에 알려 관리자 통계에 센다. 결과를 기다리지 않고, 실패해도 게임에 영향을 주지 않는다.
export function reportPlay(game: SoloKind) {
  fetch("/api/auth/plays", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ game }), keepalive: true,
  }).catch(() => {});
}

// 게임이 끝나면 바로 랭킹을 연다. 늦게 열면 그사이 나간 회원의 점수가 올라가지 않는다. 돌아온 뒤에는 다시 열지 않는다.
export function useRankingAtEnd(over: boolean, open: () => void) {
  useEffect(() => { if (over) open(); }, [over]);
}
