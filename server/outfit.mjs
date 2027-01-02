import pieces from "./closet.json" with { type: "json" };
import { sessionOwner } from "./auth.mjs";

export function activeOutfitSession(data, store) {
  return data.account && data.outfitSession && (store.driver === "dynamodb"
    ? data.outfitExpiresAt > Date.now()
    : sessionOwner(store.database, data.outfitSession) === data.account);
}

export function publicOutfit(items) {
  if (!Array.isArray(items)) return;
  const outfit = new Map();
  for (const id of items.slice(0, 3)) {
    if (typeof id !== "string" || !Object.hasOwn(pieces, id)) continue;
    const { slot } = pieces[id];
    if (!outfit.has(slot)) outfit.set(slot, id);
  }
  return outfit.size ? [...outfit.values()] : undefined;
}
