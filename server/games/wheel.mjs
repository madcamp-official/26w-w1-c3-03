import { randomInt } from "node:crypto";

const MENUS = 3;

function cleanMenus(items) {
  if (!Array.isArray(items) || items.length !== MENUS || !items.every(item =>
    typeof item === "string" && item.length <= 12 && !/[\p{Cc}\p{Cf}]/u.test(item))) return null;
  const names = items.map(item => item.normalize("NFC").trim().replace(/\s+/g, " "));
  if (names.includes("") || new Set(names.map(name => name.toLowerCase())).size !== MENUS) return null;
  return names;
}

// 메뉴를 세 개씩 내고 함께 돌리는 공동 룰렛. 승패는 없다.
export function createWheel() {
  const ready = state => state.menus.every(Boolean);
  const spinning = state => state.index != null;

  return {
    start: () => ({ menus: [null, null] }),

    act(state, player, { action, items }) {
      if (action === "editMenus") {
        if (!state.menus[player] || ready(state)) return null;
        state.menus[player] = null;
        return { state, bump: false };
      }
      if (action === "submitMenus") {
        const names = !state.menus[player] && cleanMenus(items);
        if (!names) return null;
        state.menus[player] = names;
        // Keep the revision until both submissions arrive, even on simultaneous clicks.
        return { state, bump: ready(state) };
      }
      if (action !== "spin" || !ready(state) || spinning(state)) return null;
      return { state: { ...state, index: randomInt(2 * MENUS) }, bump: true };
    },

    // 결과 없이 대기 상태로 돌아간다. 돌기 시작하면 그만둘 수 없다.
    resign: state => spinning(state) ? null : { phase: "idle" },

    // 돌리기 전 대기가 끝나면 채팅으로 돌아가고, 회전이 끝나면 결과를 확정한다.
    timeout: state => spinning(state) ? { ...state, phase: "over" } : { phase: "idle", reason: "wheelTimeout" },

    // 둘 다 내기 전에는 상대의 메뉴를 넣지 않는다.
    view({ menus, ...game }, player) {
      return {
        ...game,
        mineReady: !!menus[player],
        partnerReady: !!menus[1 - player],
        items: menus.every(Boolean) ? menus.flat() : [],
      };
    },
  };
}
