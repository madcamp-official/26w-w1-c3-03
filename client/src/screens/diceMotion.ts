// 주사위가 구르는 모습만 계산한다. 눈은 이미 정해져 있고, 그 눈이 위로 오는 자세에서 거꾸로 되짚는다.
// 바닥은 x-y 평면이고 z가 위쪽이다. 행렬은 행 우선 3x3이다.
export type Matrix = number[];
type Vector = [number, number, number];

// 1~6이 그려진 면의 방향. 마주 보는 면의 합은 7이다.
export const normals: Vector[] = [[0, 0, 1], [0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, -1, 0], [0, 0, -1]];

export const FLIGHT = 1200; // 통에서 나와 멈출 때까지 (ms)
const STAGGER = 45; // 주사위마다 나오는 간격
const LAST = FLIGHT - STAGGER * 4;
const LAND = .8; // 이 시점에 바닥에 딱 떨어지고, 남은 시간에는 조금 흔들린다.
const bounces = [[0, .26, 1], [.26, .54, .5], [.54, .72, .14]]; // 시작, 끝, 높이

const multiply = (a: Matrix, b: Matrix): Matrix => Array.from({ length: 9 }, (_, i) => {
  const row = Math.floor(i / 3) * 3, column = i % 3;
  return a[row] * b[column] + a[row + 1] * b[column + 3] + a[row + 2] * b[column + 6];
});

function rotate([x, y, z]: Vector, angle: number): Matrix {
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y,
    t * x * y + s * z, t * y * y + c, t * y * z - s * x,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}

export const turn = (matrix: Matrix, [x, y, z]: Vector): Vector =>
  [0, 3, 6].map(row => matrix[row] * x + matrix[row + 1] * y + matrix[row + 2] * z) as Vector;

// value가 위를 보게 눕히고 yaw만큼 튼 자세
export function resting(value: number, yaw: number): Matrix {
  const [x, y, z] = normals[value - 1];
  const up = z === 1 ? rotate([1, 0, 0], 0) : z === -1 ? rotate([1, 0, 0], Math.PI) : rotate([y, -x, 0], Math.PI / 2);
  return multiply(rotate([0, 0, 1], yaw), up);
}

// 모서리가 바닥을 뚫지 않도록 중심을 띄울 높이
export const lift = (matrix: Matrix, half: number) =>
  half * (Math.abs(matrix[6]) + Math.abs(matrix[7]) + Math.abs(matrix[8]));

// 같은 굴림은 다시 그려도 같은 모습이 나오도록 번호로 정하는 0~1의 값
export function scatter(seed: number) {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

// 남긴 주사위가 다시 굴릴 때마다 돌아가지 않도록 자리와 눈으로만 정한다.
export const restYaw = (index: number, value: number) => (scatter(index * 13 + value * 7) - .5) * .5;

export type Pose = { x: number; y: number; z: number; matrix: Matrix; high: number };

// order는 통에서 나오는 순서, from은 멈출 자리에서 본 통 입구의 위치다. 아직 통 안이면 null.
export function rollPose({ value, seed, index, order, time, half, from }: {
  value: number; seed: number; index: number; order: number; time: number; half: number; from: { x: number; y: number };
}): Pose | null {
  const u = Math.min(1, (time - order * STAGGER) / LAST);
  if (u < 0) return null;
  const distance = Math.hypot(from.x, from.y) || 1;
  const way: Vector = [-from.x / distance, -from.y / distance, 0];
  // 가는 방향으로 구르는 회전축. 바닥에서 미끄러지지 않는 만큼보다 조금 더 돌려 힘 있게 보이게 한다.
  const axis: Vector = [-way[1], way[0], 0];
  const spin = distance / half * (.9 + scatter(seed + .3) * .5) + Math.PI;
  const left = u < LAND ? (1 - u / LAND) ** 1.3 : 0;
  const rest = (u - LAND) / (1 - LAND);
  const rock = u < LAND ? 0 : Math.sin(rest * Math.PI * 2) * .16 * (1 - rest) ** 2;
  const twist = (scatter(seed + .7) - .5) * 5 * left;
  const matrix = multiply(rotate([0, 0, 1], twist), multiply(rotate(axis, -spin * left + rock), resting(value, restYaw(index, value))));
  const slide = (1 - Math.min(1, u / .92)) ** 1.9;
  const bounce = bounces.find(([start, end]) => u >= start && u < end);
  const at = bounce ? (u - bounce[0]) / (bounce[1] - bounce[0]) : 0;
  // 처음에는 통에서 떨어지고, 그다음부터는 튀어 올랐다 내려온다.
  const high = !bounce ? 0 : half * 3.4 * bounce[2] * (bounce[0] ? 4 * at * (1 - at) : 1 - at * at);
  return { x: from.x * slide, y: from.y * slide, z: lift(matrix, half) + high, matrix, high: high / half };
}
