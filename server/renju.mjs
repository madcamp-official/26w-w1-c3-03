// 각 교차점을 지나는 네 줄을 미리 구해 행 경계에서 돌이 이어지지 않게 한다.
const axes = Array.from({ length: 225 }, (_, at) =>
  [[1, 0], [0, 1], [1, 1], [1, -1]].map(([dx, dy]) => {
    const cells = [];
    for (let step = -14; step <= 14; step++) {
      const x = at % 15 + step * dx;
      const y = Math.floor(at / 15) + step * dy;
      if (x >= 0 && x < 15 && y >= 0 && y < 15) cells.push(y * 15 + x);
    }
    return { cells, center: cells.indexOf(at) };
  })
);

function run(board, { cells, center }) {
  let start = center, end = center;
  const color = board[cells[center]];
  while (start > 0 && board[cells[start - 1]] === color) start--;
  while (end + 1 < cells.length && board[cells[end + 1]] === color) end++;
  return cells.slice(start, end + 1);
}

export function gomokuWin(board, at) {
  for (const axis of axes[at]) {
    const line = run(board, axis);
    if (line.length === 5 || (board[at] === 2 && line.length > 5)) return line;
  }
  return [];
}

// 길이가 width인 구간에서 흑돌 사이 또는 끝에 빈칸이 딱 하나인 경우를 찾는다.
function threats(board, at, width) {
  const rows = new Map();
  for (const { cells, center } of axes[at]) {
    for (let i = Math.max(0, center - width + 1); i <= center && i + width <= cells.length; i++) {
      const end = i + width;
      if (width === 4) {
        // 열린 사는 양쪽 모두 정확히 오목으로 끝낼 수 있어야 한다.
        if (board[cells[i - 1]] !== 0 || board[cells[end]] !== 0 ||
            board[cells[i - 2]] === 1 || board[cells[end + 1]] === 1) continue;
      } else if (board[cells[i - 1]] === 1 || board[cells[end]] === 1) continue;
      const row = cells.slice(i, end);
      const stones = row.filter(p => board[p] === 1);
      if (stones.length !== width - 1) continue;
      const gap = row.find(p => board[p] === 0);
      if (gap === undefined) continue;
      // 양쪽 끝이 열린 같은 사는 하나로, 같은 방향의 서로 다른 사는 각각 센다.
      const key = stones.join(",");
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push(gap);
    }
  }
  return rows;
}

function inspectBlack(board, at) {
  board[at] = 1;
  try {
    const lengths = axes[at].map(axis => run(board, axis).length);
    if (lengths.includes(5)) return "오목";
    if (lengths.some(n => n > 5)) return "장목";
    if (threats(board, at, 5).size >= 2) return "44";
    const threes = threats(board, at, 4);
    if (threes.size < 2) return null;
    // 연장 수가 금수이거나 동시에 오목을 완성하면 열린 삼으로 인정하지 않는다.
    let valid = 0;
    for (const gaps of threes.values()) {
      if (gaps.some(gap => inspectBlack(board, gap) === null) && ++valid === 2) return "33";
    }
    return null;
  } finally {
    board[at] = 0;
  }
}

export function forbiddenMoves(board) {
  const forbidden = {};
  for (let at = 0; at < board.length; at++) {
    if (board[at]) continue;
    const reason = inspectBlack(board, at);
    if (reason && reason !== "오목") forbidden[at] = reason;
  }
  return forbidden;
}
