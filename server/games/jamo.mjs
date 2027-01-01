// 자판에 있는 자음 14개와 모음 10개로 모두 나눈다. ㄲ은 ㄱㄱ, ㅙ는 ㅗㅏㅣ, ㄺ은 ㄹㄱ이다.
const INITIAL = "ㄱ ㄱㄱ ㄴ ㄷ ㄷㄷ ㄹ ㅁ ㅂ ㅂㅂ ㅅ ㅅㅅ ㅇ ㅈ ㅈㅈ ㅊ ㅋ ㅌ ㅍ ㅎ".split(" ");
const VOWEL = "ㅏ ㅏㅣ ㅑ ㅑㅣ ㅓ ㅓㅣ ㅕ ㅕㅣ ㅗ ㅗㅏ ㅗㅏㅣ ㅗㅣ ㅛ ㅜ ㅜㅓ ㅜㅓㅣ ㅜㅣ ㅠ ㅡ ㅡㅣ ㅣ".split(" ");
const FINAL = ["", ..."ㄱ ㄱㄱ ㄱㅅ ㄴ ㄴㅈ ㄴㅎ ㄷ ㄹ ㄹㄱ ㄹㅁ ㄹㅂ ㄹㅅ ㄹㅌ ㄹㅍ ㄹㅎ ㅁ ㅂ ㅂㅅ ㅅ ㅅㅅ ㅇ ㅈ ㅊ ㅋ ㅌ ㅍ ㅎ".split(" ")];

// 완성된 한글만 넣는다. 유니코드는 초성, 중성, 종성 순서로 글자를 배열한다.
export function toJamo(word) {
  return [...word].map(letter => {
    const code = letter.codePointAt(0) - 0xac00;
    return INITIAL[Math.floor(code / 588)] + VOWEL[Math.floor(code % 588 / 28)] + FINAL[code % 28];
  }).join("");
}

// 칸마다 2(자리까지 맞음), 1(자리가 다름), 0(없음).
// 같은 자모는 정답에 있는 개수만큼만 칠하고, 자리까지 맞은 칸을 먼저 정한다.
export function colorMarks(text, answer) {
  const marks = [...text].map((jamo, i) => jamo === answer[i] ? 2 : 0);
  const left = [...answer].filter((_, i) => marks[i] !== 2);
  return marks.map((mark, i) => {
    const at = mark === 2 ? -1 : left.indexOf(text[i]);
    if (at < 0) return mark;
    left.splice(at, 1);
    return 1;
  });
}
