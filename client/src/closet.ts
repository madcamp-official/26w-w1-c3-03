import { useEffect, useState } from "react";
import pieces from "../../server/closet.json";
import type { useAchievements } from "./achievements";

export type Piece = keyof typeof pieces;
export const ids = Object.keys(pieces) as Piece[];
export const slots = ["머리", "얼굴", "목"];
export { pieces };

function read(key: string): Piece[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? ids.filter(id => value.includes(id)) : [];
  } catch { return []; }
}

export function useCloset(username: string | null, achievements: ReturnType<typeof useAchievements>) {
  const key = "catline.closet.v1." + (username ? "user." + username : "guest");
  const [record, setRecord] = useState(() => ({ key, outfit: read(key), seen: read(key + ".seen") }));
  useEffect(() => {
    function refresh() { setRecord({ key, outfit: read(key), seen: read(key + ".seen") }); }
    refresh();
    function changed(e: StorageEvent) {
      if (!e.key || e.key === key || e.key === key + ".seen") refresh();
    }
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [key]);

  const rewards = ids.map(id => {
    const { goal, target, ...piece } = pieces[id];
    const option = achievements.options.find(o => o.id === id)!;
    const value = achievements.counts[goal as "clicks" | "wins" | "spins" | "chats"];
    return { ...piece, id, target, value, earned: option.earned, detail: option.detail };
  });
  const earned = rewards.filter(r => r.earned).map(r => r.id);
  const valid = (list: Piece[]) => slots.flatMap((_, i) =>
    earned.filter(id => pieces[id].slot === i && list.includes(id)).slice(0, 1));
  const outfit = record.key === key ? valid(record.outfit) : [];
  const fresh = earned.filter(id => record.key === key && !record.seen.includes(id));
  function markSeen(id: Piece) {
    const seen = [...new Set([...record.seen, id])];
    setRecord({ ...record, seen });
    try { localStorage.setItem(key + ".seen", JSON.stringify(seen)); } catch { /* 탭에서만 유지 */ }
  }
  function save(items: Piece[]) {
    const outfit = valid(items);
    if (outfit.length !== items.length || record.key !== key) return false;
    try { localStorage.setItem(key, JSON.stringify(outfit)); } catch { return false; }
    setRecord({ ...record, outfit });
    return true;
  }
  return { rewards, outfit, earned, fresh, save, markSeen };
}
