// 대기 화면에서 혼자 하는 게임의 규칙. 서버와 주고받는 것은 없다.

// 생선 받기. 길이는 게임 칸의 너비를 100으로 본 값이고, 속도는 1초에 움직이는 길이다.
export const field = { width: 100, height: 150, cat: 30, item: 13 };
const lives = 3;
const catSpeed = 320;
const mouth = { top: field.height - field.cat * .85, bottom: field.height - field.cat * .3 };
const reach = { fish: 15, gold: 15, cucumber: 11 }; // 오이는 살짝 스친 정도로는 맞지 않는다.

export type Falling = { id: number; kind: keyof typeof reach; x: number; y: number };
export type FishGame = {
  time: number; nextAt: number; nextId: number;
  cat: number; items: Falling[];
  score: number; lives: number;
  mood?: "happy" | "scared"; moodUntil: number;
};

export function startFish(): FishGame {
  return { time: 0, nextAt: .3, nextId: 1, cat: field.width / 2, items: [], score: 0, lives, moodUntil: 0 };
}

export function clampCat(x: number) {
  return Math.max(field.cat / 2, Math.min(field.width - field.cat / 2, x));
}

// 5초마다 한 단계씩 빨라진다. 떨어지는 간격도 함께 줄여야 빨라진 만큼 어려워진다.
export function fishPace(time: number) {
  const level = Math.floor(time / 5);
  return {
    speed: Math.min(480, 55 * 1.4 ** level),
    interval: Math.max(.18, .95 * .76 ** level),
    cucumbers: Math.min(.5, .22 + level * .05),
  };
}

// target은 손가락이나 마우스가 가리키는 자리다.
export function stepFish(game: FishGame, seconds: number, target: number, random = Math.random): FishGame {
  if (!game.lives) return game;
  const time = game.time + seconds;
  const distance = clampCat(target) - game.cat;
  const cat = game.cat + Math.sign(distance) * Math.min(Math.abs(distance), catSpeed * seconds);
  const next = { ...game, time, cat, mood: time < game.moodUntil ? game.mood : undefined };

  const { speed, interval, cucumbers } = fishPace(time);
  const drop = speed * seconds;
  next.items = [];
  for (const item of game.items) {
    const y = item.y + drop;
    // 한 프레임에 입을 지나쳐도 놓치지 않도록 지나온 구간으로 확인한다.
    const caught = y >= mouth.top && item.y <= mouth.bottom && Math.abs(item.x - cat) <= reach[item.kind];
    if (caught) {
      if (item.kind === "cucumber") next.lives = Math.max(0, next.lives - 1);
      else next.score += item.kind === "gold" ? 5 : 1;
      next.mood = item.kind === "cucumber" ? "scared" : "happy";
      next.moodUntil = time + .5;
    } else if (y < field.height + field.item) next.items.push({ ...item, y });
  }

  if (time >= game.nextAt) {
    const pick = random();
    const edge = field.item / 2;
    next.items.push({
      id: game.nextId, y: -field.item,
      kind: pick < cucumbers ? "cucumber" : pick > .95 ? "gold" : "fish",
      x: edge + random() * (field.width - field.item),
    });
    next.nextId = game.nextId + 1;
    next.nextAt = time + interval;
  }
  return next;
}

// 숫자야구. 둘이 하는 게임의 규칙(server/games/baseball.mjs)과 같다.
export function drawDigits(length: number, random = Math.random) {
  const left = [..."123456789"];
  return Array.from({ length }, () => left.splice(Math.floor(random() * left.length), 1)[0]).join("");
}

// [스트라이크, 볼]
export function judgeDigits(text: string, answer: string) {
  const strikes = [...text].filter((digit, i) => digit === answer[i]).length;
  return [strikes, [...text].filter(digit => answer.includes(digit)).length - strikes];
}
