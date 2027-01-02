// 요트 다이스의 점수. "세계 게임전집 51"의 규칙이다. 화면의 예상 점수와 1인용 게임도 이 파일을 쓴다.
export const DICE = 5;
export const ROLLS = 3;
export const UPPER_GOAL = 63;
export const UPPER_BONUS = 35;

const sum = dice => dice.reduce((total, value) => total + value, 0);
const most = dice => Math.max(...dice.map(value => dice.filter(other => other === value).length));
const straight = (dice, length) => [1, 2, 3].some(from =>
  from + length <= 7 && Array.from({ length }, (_, i) => from + i).every(value => dice.includes(value)));

// 앞의 여섯 개는 1~6의 눈이다. 번호가 이벤트에 쓰이므로 순서를 바꾸지 않는다.
export const categories = [
  ...["에이스", "듀스", "트레이", "포", "파이브", "식스"].map((name, i) => ({
    name, hint: `${i + 1}의 합`, points: dice => sum(dice.filter(value => value === i + 1)),
  })),
  { name: "초이스", hint: "눈 5개의 합", points: sum },
  { name: "포 다이스", hint: "같은 눈 4개 · 합계", points: dice => most(dice) >= 4 ? sum(dice) : 0 },
  // 같은 눈 5개도 인정한다.
  { name: "풀하우스", hint: "3개 + 2개 · 합계", points: dice => new Set(dice).size <= 2 && most(dice) !== 4 ? sum(dice) : 0 },
  { name: "S. 스트레이트", hint: "이어진 눈 4개 · 15점", points: dice => straight(dice, 4) ? 15 : 0 },
  { name: "L. 스트레이트", hint: "이어진 눈 5개 · 30점", points: dice => straight(dice, 5) ? 30 : 0 },
  { name: "요트", hint: "같은 눈 5개 · 50점", points: dice => most(dice) === 5 ? 50 : 0 },
];

// scores는 족보 순서대로 기록한 점수이고 비어 있으면 null이다.
export function totals(scores) {
  const upper = sum(scores.slice(0, 6));
  const bonus = upper >= UPPER_GOAL ? UPPER_BONUS : 0;
  return { upper, bonus, total: sum(scores) + bonus };
}

export const emptyScores = () => categories.map(() => null);

// 굴리기 전이거나 남긴 주사위가 잘못되면 null. 첫 번째 굴림은 모두 굴린다.
export function roll(dice, rolls, keep, one) {
  if (rolls >= ROLLS) return null;
  if (!rolls) return Array.from({ length: DICE }, one);
  if (!Array.isArray(keep) || keep.length !== DICE || !keep.every(value => typeof value === "boolean")) return null;
  // 다섯 개를 다 남기면 굴릴 것이 없다.
  return keep.every(Boolean) ? null : dice.map((value, i) => keep[i] ? value : one());
}
