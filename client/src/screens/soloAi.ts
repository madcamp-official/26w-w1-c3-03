// 혼자 하는 틱택토와 오목의 상대. 빈칸은 0, 선공은 1, 후공은 2다.
const ticLines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const empties = (board: number[]) => board.flatMap((value, at) => value ? [] : [at]);
const pick = <T,>(list: T[], random: () => number) => list[Math.floor(random() * list.length)];

function place(board: number[], at: number, player: number) {
  const next = [...board];
  next[at] = player;
  return next;
}

function completes(board: number[], player: number) {
  return empties(board).find(at => ticLines.some(line =>
    line.includes(at) && line.every(i => i === at || board[i] === player)));
}

// 이기면 양수, 지면 음수. 빨리 이기고 늦게 지는 수를 고른다.
function outcome(board: number[], turn: number, me: number): number {
  const left = empties(board);
  if (ticLines.some(line => line.every(i => board[i] === 3 - turn))) return (turn === me ? -1 : 1) * (left.length + 1);
  if (!left.length) return 0;
  const results = left.map(at => outcome(place(board, at, turn), 3 - turn, me));
  return turn === me ? Math.max(...results) : Math.min(...results);
}

// 이길 수 있으면 이기고 막을 수 있으면 막는다. 나머지는 skill의 확률로 가장 좋은 수를, 아니면 아무 데나 둔다.
export function ticMove(board: number[], me: number, skill: number, random = Math.random) {
  const urgent = completes(board, me) ?? completes(board, 3 - me);
  if (urgent !== undefined) return urgent;
  const left = empties(board);
  // 빈 판은 어디에 두어도 비길 수 있어 계산하지 않는다.
  if (left.length === 9 || random() >= skill) return pick(left, random);
  const results = left.map(at => outcome(place(board, at, me), 3 - me, me));
  const best = Math.max(...results);
  return pick(left.filter((_, i) => results[i] === best), random);
}

const SIZE = 15;
// 한 점을 지나는 다섯 칸짜리 줄을 미리 구한다.
const windows = Array.from({ length: SIZE * SIZE }, (_, at) => {
  const found: number[][] = [];
  const x = at % SIZE, y = Math.floor(at / SIZE);
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    for (let start = -4; start <= 0; start++) {
      const cells = Array.from({ length: 5 }, (_, i) => [x + dx * (start + i), y + dy * (start + i)]);
      if (cells.every(([cx, cy]) => cx >= 0 && cx < SIZE && cy >= 0 && cy < SIZE)) {
        found.push(cells.map(([cx, cy]) => cy * SIZE + cx).filter(cell => cell !== at));
      }
    }
  }
  return found;
});
// 다섯 칸 안에 같은 색만 있을 때 돌의 개수에 따른 가치. 공격을 수비보다 조금 높게 둔다.
const attack = [1, 12, 120, 1500, 1000000];
const defend = [0, 10, 100, 1300, 100000];

// forbidden은 흑이 둘 수 없는 자리다.
export function gomokuMove(board: number[], me: number, forbidden: Record<number, unknown> = {}, random = Math.random) {
  if (!board.some(Boolean)) return Math.floor(board.length / 2);
  let best = -1, moves: number[] = [];
  for (const at of empties(board)) {
    if (forbidden[at]) continue;
    let value = 0;
    for (const line of windows[at]) {
      const mine = line.filter(cell => board[cell] === me).length;
      const theirs = line.filter(cell => board[cell] === 3 - me).length;
      if (!theirs) value += attack[mine];
      if (!mine) value += defend[theirs];
    }
    if (value > best) { best = value; moves = []; }
    if (value === best) moves.push(at);
  }
  return pick(moves, random);
}
