import rules from "./rules.json" with { type: "json" };

const { throws: perPlayer, minSpeed, maxSpeed, aim, centerSpeed, speedRange, edge, rings } = rules.darts;

// 쓸어 올린 방향이 좌우를, 속도가 높낮이를 정한다. vx와 vy는 1초에 던지는 영역 너비의 몇 배를
// 움직였는지이고 위쪽과 오른쪽이 양수다. 판의 가운데가 (0, 0), 반지름이 1이다.
export function land(vx, vy) {
  if (!Number.isFinite(vx) || !Number.isFinite(vy) || vy <= 0) return null;
  const speed = Math.hypot(vx, vy);
  if (speed < minSpeed) return null;
  const x = Math.max(-9, Math.min(9, aim * vx / vy));
  const y = (Math.min(speed, maxSpeed) - centerSpeed) / speedRange;
  const distance = Math.hypot(x, y);
  const score = rings.find(ring => distance <= ring.radius)?.score ?? 0;
  // 빗나간 다트도 두 화면에 똑같이 보이도록 판 바로 바깥으로 당긴다.
  const scale = Math.min(1, edge / distance);
  return { x: x * scale, y: y * scale, score };
}

// 초대한 사람부터 번갈아 던지고 합계가 높은 사람이 이긴다.
export function createDarts() {
  const seat = (state, player) => player === state.host ? 1 : 2;
  const turn = ({ throws }) => throws.length % 2 + 1;
  const finish = (state, winner, reason) => ({ ...state, phase: "over", winner, ...(reason && { reason }) });

  return {
    start: match => ({ match, throws: [] }),

    act(state, player, request) {
      if (request.action !== "throw" || seat(state, player) !== turn(state)) return null;
      const landed = land(request.vx, request.vy);
      if (!landed) return null;
      const next = { ...state, throws: [...state.throws, { player: turn(state), ...landed }] };
      if (next.throws.length < perPlayer * 2) return { state: next, bump: true };
      const [host, guest] = [1, 2].map(who =>
        next.throws.reduce((sum, { player, score }) => sum + (player === who ? score : 0), 0));
      return { state: finish(next, host === guest ? 0 : host > guest ? 1 : 2), bump: true };
    },

    resign: (state, player) => finish(state, 3 - seat(state, player), "resign"),
    timeout: state => finish(state, 3 - turn(state), "timeout"),
    view: state => state.phase === "play" ? { ...state, turn: turn(state) } : state,
  };
}
