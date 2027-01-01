import { randomInt } from "node:crypto";
import { createGuess } from "./guess.mjs";
import rules from "./rules.json" with { type: "json" };

const { length } = rules.baseball;

// 1~9 중 서로 다른 숫자. 판정은 [스트라이크, 볼]이다.
export const createBaseball = () => createGuess("baseball", {
  draw() {
    const left = [..."123456789"];
    return Array.from({ length }, () => left.splice(randomInt(left.length), 1)[0]).join("");
  },
  judge(text, answer) {
    const strikes = [...text].filter((digit, i) => digit === answer[i]).length;
    const hits = [...text].filter(digit => answer.includes(digit)).length;
    return [strikes, hits - strikes];
  },
  solved: ([strikes]) => strikes === length,
});
