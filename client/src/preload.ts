import { places, menuChoices } from "./screens/lunchData";

const choices = [...places.flatMap(group => group.choices), ...menuChoices("전체"), ...menuChoices("술")];

// 메뉴 룰렛에서 글꼴별로 보이는 글자. 한글 글꼴은 수백 조각으로 나뉘어 있어 쓰는 글자의 조각만 받는다.
// 문구가 바뀌어 여기에 없는 글자가 생겨도, 그 조각만 화면을 열 때 받게 될 뿐 오류는 나지 않는다.
const fonts: [font: string, text: string][] = [
  ["400 16px Jua", "오늘은 어디서 먹을까? 이 6곳으로 돌리기 › 오늘 뭐 먹지? 학식 · 근처 맛집 룰렛 추천 안주 다른 안주 룰렛 돌리기" +
    "돌아간다냥! 과연 오늘은? 골랐다냥! 여기서 멈추기! 멈추는 중… 결과 공개! 한 번 더 돌리기 다시 돌리기" +
    "오늘의 학식 확인하기 교내 식당 정보 보기 ↗ 이규동" +
    "뭐 먹을까냥? 배고프다냥! 밥 먹고 낮잠! 맛있게 먹어! 한 입만 줘! 맛있는 시간! 생선 어때? 같이 먹을래?" +
    places.map(group => group.title).join("") + choices.map(choice => choice.name + choice.meal + (choice.snacks?.join("") ?? "")).join("")],
  ["700 16px Gaegu", "가고 싶은 곳을 골라 봐! 오늘은 여기다냥! 오늘의 메뉴는 오늘의 술은 이런 얘기는 어때?" +
    "뭐 먹을까냥? 배고프다냥! 밥 먹고 낮잠! 맛있게 먹어! 한 입만 줘! 맛있는 시간! 생선 어때? 같이 먹을래?"],
  ['400 16px "Bagel Fat One"', "!" + choices.map(choice => choice.name).join("")],
  ['500 16px "Noto Sans KR Variable"', "‹ 홈으로 다시 고르기 룰렛으로 후보 6곳 메뉴 룰렛 교내 식단과 매장 운영 여부는 방문 전에 확인해 주세요." +
    "식당을 누르면 추천 정보가 바로 열려요. 전체 점심 저녁 술 종류를 고르고 룰렛을 돌려 보세요." +
    "빨간 화살표가 가리키는 후보를 뽑아요. 식당을 뽑아요. 지금이다 싶을 때 멈춰요. 마음이 가는 순간 멈춰요." +
    "마지막 한 바퀴! 오늘은 여기다냥! 이걸로 결정! 다시 돌리기" +
    places.map(group => group.title + group.prompt + group.description).join("") +
    choices.map(choice => choice.name + choice.meal + choice.place + choice.question).join("")],
];

const images = [...new Set([
  "chef", ...places.map(group => group.icon),
  "slice0", "slice1", "slice2", "slice3", "slice4", "slice5", "pin",
  ...choices.map(choice => choice.icon), "spark", "shine",
])];

// 참조가 없으면 브라우저가 미리 받은 그림을 메모리에서 지울 수 있다.
const kept: HTMLImageElement[] = [];

function preloadLunch() {
  for (const name of images) {
    const image = new Image();
    image.src = "/lunch/" + name + ".svg";
    kept.push(image);
  }
  // 실패하면 원래대로 화면을 열 때 받는다.
  for (const [font, text] of fonts) document.fonts.load(font, text).catch(() => {});
}

// 첫 화면이 느려지지 않도록, 첫 화면의 그림과 글꼴을 다 받은 뒤에 시작한다.
export function preloadAfterHome() {
  const start = () => { void document.fonts.ready.then(preloadLunch); };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
