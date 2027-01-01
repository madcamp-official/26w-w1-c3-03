import { randomInt } from "node:crypto";
import { createGuess } from "./guess.mjs";
import { colorMarks, toJamo } from "./jamo.mjs";
import { words } from "./words.mjs";

// 단어를 자모로 나눠 맞힌다. 판정은 칸마다 2(초록), 1(노랑), 0(회색)이다.
// 방마다 하나씩 만들므로 목록을 다 쓸 때까지 같은 단어가 나오지 않는다.
export function createWord() {
  let left = [];
  return createGuess("word", {
    draw() {
      if (!left.length) left = [...words];
      return left.splice(randomInt(left.length), 1)[0];
    },
    judge: (text, answer) => colorMarks(text, toJamo(answer)),
    solved: marks => marks.every(mark => mark === 2),
  });
}
