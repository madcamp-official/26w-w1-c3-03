export type Choice = {
  name: string;
  meal: string;
  place: string;
  icon: string;
  question: string;
  outing?: { theme: Exclude<OutingCategory, "대전">; search: string };
  snacks?: string[];
  link?: { label: string; url: string };
};

export type LunchGroup = {
  title: string;
  prompt: string;
  description: string;
  icon: string;
  color: string;
  choices: Choice[];
};

const campus = "https://www.kaist.ac.kr/kr/html/campus/";
const dining = { label: "교내 식당 정보 보기", url: campus + "053001.html?dvs_cd=fclt" };
const cafeteria = { ...dining, label: "오늘의 학식 확인하기" };
const quick = { ...dining, url: campus + "053306.html" };
const cafe = (id: string) => ({
  label: "식당 정보 보기",
  url: "https://www.diningcode.com/profile.php?rid=" + id,
});

function choice(name: string, meal: string, place: string, icon: string, question: string, link?: Choice["link"]): Choice {
  return { name, meal, place, icon, question, link };
}

export const colors = ["#ffbd7d", "#ffe68c", "#deefac", "#bfdef7", "#ffb6a9", "#ded6fa"];
export const places: LunchGroup[] = [
  {
    title: "학식과 태울관", prompt: "학교 안에서 든든하게 먹을까?",
    description: "학생식당 3곳과 태울관 식당 3곳", icon: "tray", color: "#fffef5",
    choices: [
      choice("서맛골", "서측 학생식당", "W2 · 서측 학생회관 1층", "tray", "학식에 나오면 꼭 먹는 반찬 있어요?", cafeteria),
      choice("동맛골", "동측 학생식당", "E5 · 교직원회관 1층", "tray", "오늘 학식에 딱 하나 추가한다면?", cafeteria),
      choice("카이마루", "북측 카페테리아", "N11 · 학생식당 1층", "tray", "학교 급식 중에 제일 그리운 메뉴는?", cafeteria),
      choice("제순식당", "제육볶음", "N13 · 태울관 2층", "jeyuk", "제육은 쌈 싸 먹기 vs 밥에 비비기?", dining),
      choice("인생설렁탕", "설렁탕", "N13 · 태울관 2층", "seolleongtang", "국밥에 밥을 처음부터 말아 먹어요?", dining),
      choice("역전우동", "우동", "N13 · 태울관 2층", "noodles", "우동에 하나만 추가하면 새우 vs 유부?", dining),
    ],
  },
  {
    title: "카이마루 푸드코트", prompt: "카이마루에서 뭐 먹을까?",
    description: "N11 1층에서 고르는 여섯 가지", icon: "noodles", color: "#ffe58d",
    choices: [
      choice("별리달리", "돈가스", "N11 · 카이마루 1층", "pork", "돈가스 소스는 부먹 vs 찍먹?", dining),
      choice("리틀하노이", "쌀국수", "N11 · 카이마루 1층", "pho", "쌀국수에 고수 넣는 편이에요?", dining),
      choice("더큰식탁", "한식", "N11 · 카이마루 1층", "tray", "집밥이 생각나는 날엔 뭘 먹어요?", dining),
      choice("웰차이", "중식", "N11 · 카이마루 1층", "jjajang", "둘이서 짜장과 짬뽕 나눠 먹을까요?", dining),
      choice("롤링파스타", "파스타", "N11 · 카이마루 1층", "pasta", "파스타 소스는 크림 vs 토마토?", dining),
      choice("오니기리와 이규동", "규동", "N11 · 카이마루 1층", "gyudon", "덮밥에 달걀은 반숙 vs 완숙?", dining),
    ],
  },
  {
    title: "교내 간편식", prompt: "간단히 한 끼 해결할까?",
    description: "도시락부터 피자, 샐러드까지", icon: "pizza", color: "#ffccc3",
    choices: [
      choice("더큰도시락", "도시락", "W2 · 서측 학생회관 2층", "tray", "도시락 들고 어디서 먹고 싶어요?", dining),
      choice("캠토", "토스트", "N11 · 카이마루 1층", "toast", "토스트에 딸기잼 넣어도 괜찮아요?", dining),
      choice("베어스타코", "타코", "N11 · 카이마루 1층", "taco", "타코에 매운 소스 얼마나 넣어요?", dining),
      choice("대덕동네 피자", "피자", "W2 · 서측 학생회관 1층", "pizza", "피자 끝부분까지 다 먹어요?", quick),
      choice("퀴즈노스", "샌드위치", "N13-1 · 장영신학생회관 1층", "sandwich", "나만의 샌드위치 조합이 있어요?", quick),
      choice("오샐러드", "샐러드볼", "N7-1 · 원자력 및 양자공학과 1층", "salad", "샐러드에 꼭 넣는 토핑은 뭐예요?", quick),
    ],
  },
  {
    title: "어은동", prompt: "어은동으로 걸어갈까?",
    description: "손칼국수, 솥밥, 로제파스타 등", icon: "kalguksu", color: "#cbe5f9",
    choices: [
      choice("안골손칼국수", "손칼국수", "어은로58번길 16", "kalguksu", "칼국수에 해물파전도 같이 시킬까요?", cafe("FXCwT4MblP82")),
      choice("살림하는남자", "제육덮밥", "어은로58번길 60", "jeyuk-rice", "딱 한 가지 덮밥만 먹는다면 뭘 고를래요?", cafe("zskaklSmXkzF")),
      choice("사랑담은", "솥밥", "대학로203번길 17", "sotbap", "솥밥 먹고 누룽지도 챙기는 편이에요?", cafe("FVnwpFtFaXwO")),
      choice("기시맹", "우동", "어은로52번길 1", "noodles", "찬 우동이 좋아요, 뜨끈한 우동이 좋아요?", cafe("Q7iyCRTAJ5Xz")),
      choice("무어", "로제파스타", "어은로58번길 20", "rose-pasta", "같이 먹을 때 메뉴 나눠 먹는 거 좋아해요?", cafe("vCo2fo0pkqkm")),
      choice("화화돈 어은점", "돈가스", "어은로48번길 24", "pork", "돈가스랑 쌀국수 중 하나만 고른다면?", cafe("e3aFPx9KPtPa")),
    ],
  },
  {
    title: "궁동", prompt: "궁동 맛집으로 갈까?",
    description: "카레, 짜장면, 오리쌀국수 등", icon: "vongole", color: "#ded6fa",
    choices: [
      choice("별리달리 궁동점", "돈가스", "궁동로18번길 45", "pork", "바삭한 등심 vs 부드러운 안심?", cafe("31z6aG6KxT4K")),
      choice("카리코 충남대점", "치킨카레", "대학로76번안길 31", "curry", "카레에 올리고 싶은 토핑은 뭐예요?", cafe("sQLtoNtafMHj")),
      choice("연래춘대반점", "짜장면", "대학로 78", "jjajang", "탕수육이랑 군만두 중 뭐 시킬까요?", cafe("EIlssTwd4zrB")),
      choice("페페스 파스타", "봉골레", "대학로 145", "vongole", "맛집 앞에서 몇 분까지 기다릴 수 있어요?", cafe("oVVi835KGIti")),
      choice("나와민오리국수", "오리쌀국수", "궁동 480-2", "duck-pho", "여행 가서 가장 기억에 남은 음식은?", cafe("6z0ui65GbEqS")),
      choice("하루카츠", "돈카츠", "궁동로18번길 87", "pork", "배불러도 디저트는 따로 들어가요?", cafe("SLg7vNLiZ1Qg")),
    ],
  },
];

export const categories = ["전체", "점심", "저녁", "술"] as const;
export type Category = typeof categories[number];

export function mealCategory(now = new Date()): "점심" | "저녁" {
  const hour = (now.getUTCHours() + 9) % 24;
  return hour >= 5 && hour < 16 ? "점심" : "저녁";
}

function drink(name: string, icon: string, question: string, snacks: string[]): Choice {
  return { ...choice(name, "", "", icon, question), snacks };
}

const drinks = [
  drink("맥주", "beer", "바삭한 안주 중 제일 좋아하는 건?", ["페퍼로니 피자", "프라이드치킨", "감자튀김", "버터구이 오징어", "소시지 구이"]),
  drink("소주", "soju", "포장마차에서 제일 먼저 찾는 메뉴는?", ["얼큰한 어묵탕", "삼겹살", "골뱅이무침", "닭발", "바지락탕"]),
  drink("레드와인", "wine", "저녁 식사에 어울리는 음악을 고른다면?", ["채끝 스테이크", "라구 파스타", "숙성 치즈", "양갈비 구이", "버섯 리소토"]),
  drink("하이볼", "highball", "레몬이랑 자몽 중 더 좋아하는 향은?", ["새우 타코", "닭다리살 꼬치", "가라아게", "명란구이", "오코노미야키"]),
  drink("막걸리", "makgeolli", "비 오는 날 생각나는 음식이 있어요?", ["김치전", "해물파전", "두부김치", "감자전", "도토리묵무침"]),
  drink("사케", "sake", "일본 여행을 간다면 가장 먹고 싶은 건?", ["모둠 초밥", "광어 사시미", "달걀말이", "장어구이", "은대구 구이"]),
  drink("흑맥주", "stout", "단짠 조합 중 가장 좋아하는 건?", ["바비큐 폭립", "훈제오리", "초콜릿 브라우니", "베이컨 버거", "비프 스튜"]),
  drink("밀맥주", "wheat", "날씨가 좋은 날 어디서 먹고 싶어요?", ["독일식 흰 소시지", "훈제연어 샐러드", "피시 앤 칩스", "프레첼", "허브 로스트치킨"]),
  drink("화이트와인", "white-wine", "해산물 요리 중 하나를 고른다면?", ["봉골레 파스타", "레몬 버터 새우", "관자구이", "도미 카르파초", "바질 카프레제"]),
  drink("로제와인", "rose-wine", "피크닉에 챙겨 가고 싶은 음식은?", ["멜론 프로슈토", "무화과 브루스케타", "연어 타르타르", "복숭아 샐러드", "마르게리타 피자"]),
  drink("위스키", "rocks", "요즘 자주 듣는 노래 한 곡은?", ["다크 초콜릿", "훈제 아몬드", "육포", "고다 치즈", "말린 무화과"]),
  drink("진토닉", "gin-tonic", "향이 좋은 허브나 과일이 있어요?", ["오이 카나페", "레몬 올리브", "새우 칵테일", "생선 타코", "딜 크림치즈 크래커"]),
  drink("모히토", "mojito", "지금 바다로 떠난다면 어디로 갈까요?", ["나초와 과카몰리", "라임 치킨윙", "망고 살사", "코코넛 새우", "쿠바 샌드위치"]),
  drink("매실주", "plum-wine", "새콤한 맛과 달콤한 맛 중 어느 쪽이에요?", ["돼지고기 생강구이", "가지튀김", "닭강정", "유자 연근샐러드", "모둠 튀김"]),
  drink("복분자주", "bokbunja", "가족과 먹던 음식 중 가장 생각나는 건?", ["소갈비찜", "오리 주물럭", "떡갈비", "돼지갈비 구이", "산적 꼬치"]),
  drink("청주", "cheongju", "따뜻한 국물 요리 중 좋아하는 건?", ["불고기 전골", "굴전", "맑은 대구탕", "도미찜", "전복 버터구이"]),
  drink("동동주", "dongdongju", "전통시장에 가면 꼭 사는 음식은?", ["녹두빈대떡", "보쌈", "메밀전병", "부추전", "더덕구이"]),
  drink("고량주", "kaoliang", "중식당에서 꼭 시키는 요리가 있나요?", ["양꼬치", "마라샹궈", "꿔바로우", "깐풍기", "유린기"]),
];

// 룰렛을 나가기 전까지 술마다 남은 안주를 따로 기억한다.
export function createSnackPicker() {
  const bags = new Map<Choice, { remaining: string[]; last: string }>();
  return (item: Choice) => {
    if (!item.snacks?.length) return "";
    const bag = bags.get(item) ?? { remaining: [] as string[], last: "" };
    if (!bag.remaining.length) bag.remaining = [...item.snacks];
    const options = bag.remaining.length > 1 ? bag.remaining.filter(s => s !== bag.last) : bag.remaining;
    bag.last = options[Math.floor(Math.random() * options.length)];
    bag.remaining.splice(bag.remaining.indexOf(bag.last), 1);
    bags.set(item, bag);
    return bag.last;
  };
}

// 식당 위치와 음식 분류는 제외하고 같은 음식은 한 칸만 사용한다.
const excluded = new Set(["서측 학생식당", "동측 학생식당", "북측 카페테리아", "한식", "중식", "돈카츠"]);
const allMeals = [
  choice("돈가스", "", "", "pork", "돈가스 먹을 때 수프부터 먹어요?"),
  choice("쌀국수", "", "", "pho", "쌀국수에 숙주는 많이 넣는 편이에요?"),
  choice("비빔밥", "", "", "bowl", "비빔밥에서 꼭 필요한 나물 하나는?"),
  choice("햄버거", "", "", "burger", "감자튀김은 바삭한 쪽 vs 포슬한 쪽?"),
  choice("김치찌개", "", "", "stew", "김치찌개는 돼지고기 vs 참치?"),
  choice("초밥", "", "", "sushi", "초밥은 어떤 것부터 먹어요?"),
  choice("파스타", "", "", "pasta", "크림, 토마토, 오일 중 어떤 소스가 좋아요?"),
  choice("피자", "", "", "pizza", "피자에 파인애플 올리는 거 어때요?"),
  choice("제육덮밥", "", "", "jeyuk-rice", "제육에 반숙 달걀 하나 추가할까요?"),
  choice("부대찌개", "", "", "budae", "라면 사리 말고 또 뭘 넣고 싶어요?"),
  choice("타코", "", "", "taco", "타코에 고수 넣는 편이에요?"),
  choice("우동", "", "", "noodles", "우동에 곁들이고 싶은 튀김은?"),
  choice("김밥", "", "", "gimbap", "김밥에 꼭 넣고 싶은 재료는?"),
  choice("냉면", "", "", "naengmyeon", "물냉면이 좋아요, 비빔냉면이 좋아요?"),
  choice("닭갈비", "", "", "dakgalbi", "닭갈비에 떡이랑 고구마 중 뭘 더 넣을까요?"),
  choice("떡볶이", "", "", "tteokbokki", "떡볶이에 곁들일 분식 하나만 고른다면?"),
  choice("라멘", "", "", "ramen", "라멘에 어떤 토핑을 추가해요?"),
  choice("볶음밥", "", "", "fried-rice", "볶음밥에 달걀은 반숙 vs 완숙?"),
  choice("마라탕", "", "", "malatang", "마라탕에 꼭 넣는 재료가 있어요?"),
  choice("치킨", "", "", "chicken", "프라이드랑 양념 중 어떤 쪽이에요?"),
  choice("순두부찌개", "", "", "sundubu", "순두부찌개에 달걀을 풀어 먹나요?"),
  choice("포케", "", "", "poke", "포케에 연어랑 참치 중 뭘 올릴까요?"),
];
const names = new Set(allMeals.map(item => item.name));
for (const { choices } of places) {
  for (const { meal, icon, question } of choices) {
    if (excluded.has(meal) || names.has(meal)) continue;
    allMeals.push(choice(meal, "", "", icon, question));
    names.add(meal);
  }
}

// 간편식과 한 그릇 메뉴는 점심에, 구이와 전골 등은 저녁에 배정한다.
const lunchNames = new Set([
  "돈가스", "쌀국수", "비빔밥", "햄버거", "김치찌개", "초밥",
  "김밥", "냉면", "떡볶이", "볶음밥", "포케", "규동",
  "도시락", "토스트", "샌드위치", "샐러드볼", "치킨카레", "짜장면",
]);
const menus = {
  전체: allMeals,
  점심: allMeals.filter(item => lunchNames.has(item.name)),
  저녁: allMeals.filter(item => !lunchNames.has(item.name)),
  술: drinks,
};

export function menuChoices(category: Category) {
  return menus[category];
}

export const outingCategories = ["대전", "산책", "실내", "체험", "야경"] as const;
export type OutingCategory = typeof outingCategories[number];
export type DrawCategory = Category | OutingCategory;

function outing(theme: Exclude<OutingCategory, "대전">, name: string, icon: string, search: string, question: string): Choice {
  return { name, icon, meal: "", place: "", question, outing: { theme, search: search.startsWith("대전") ? search : "대전 " + search } };
}

export const outings = [
  outing("산책", "한밭수목원", "🌳", "한밭수목원", "숲길을 걷다가 마음에 드는 나무 앞에서 사진을 남겨요."),
  outing("실내", "과학관 탐방", "🚀", "국립중앙과학관", "국립중앙과학관에서 가장 신기한 전시를 하나씩 골라 봐요."),
  outing("체험", "볼링 한 판", "🎳", "볼링장", "마지막 프레임에 역전할 수 있을까요?"),
  outing("야경", "엑스포다리", "🌉", "엑스포다리", "다리 위에서 갑천에 비친 불빛을 찍어 봐요."),
  outing("산책", "갑천 산책", "🌿", "갑천 산책로", "좋아하는 노래를 한 곡씩 추천하며 강변을 걸어요."),
  outing("산책", "소제동 산책", "☕", "소제동 카페거리", "골목을 구경하다가 끌리는 카페에 들어가요."),
  outing("산책", "장태산 숲길", "🌲", "장태산자연휴양림", "메타세쿼이아 사이에서 잠깐 쉬어 가요."),
  outing("실내", "미술관 관람", "🎨", "대전시립미술관", "대전시립미술관에서 서로의 최애 작품을 맞혀 봐요."),
  outing("실내", "보드게임", "🎲", "보드게임 카페", "둘 다 처음 해 보는 게임에 도전해요."),
  outing("실내", "영화 보기", "🎬", "영화관", "영화가 끝나면 각자 한 줄 평을 남겨 봐요."),
  outing("체험", "방탈출", "🔐", "방탈출 카페", "힌트 세 번 안에 탈출할 수 있을까요?"),
  outing("체험", "클라이밍", "🧗", "실내 클라이밍", "쉬운 코스부터 차근차근 함께 도전해요."),
  outing("체험", "네 컷 사진", "📸", "셀프 사진관", "마지막 한 컷은 고양이 포즈로 찍어 봐요."),
  outing("야경", "대동하늘공원", "🌙", "대동하늘공원", "풍차 옆에서 반짝이는 대전 시내를 내려다봐요."),
  outing("야경", "한빛탑", "✨", "한빛탑", "한빛탑이 한눈에 들어오는 사진 명당을 찾아요."),
  outing("야경", "으능정이", "🌃", "으능정이문화의거리", "저녁 거리를 걷다가 간식을 하나씩 골라요."),
  outing("산책", "캠퍼스 산책", "👟", "카이스트 본원", "서로 좋아하는 캠퍼스 산책길을 소개해요."),
  outing("산책", "피크닉", "🧺", "유림공원", "돗자리에 앉아 함께 들을 노래를 한 곡씩 골라요."),
  outing("산책", "자전거", "🚲", "갑천 자전거길", "강바람을 맞으며 둘이 같은 속도로 달려 봐요."),
  outing("실내", "노래방", "🎤", "코인노래방", "첫 곡은 둘 다 아는 노래로 골라 봐요."),
  outing("실내", "오락실", "🕹️", "오락실", "서로 자신 있는 게임을 하나씩 골라 대결해요."),
  outing("실내", "만화카페", "📚", "만화카페", "상대가 좋아할 만한 만화책을 한 권씩 찾아 줘요."),
  outing("체험", "그림 그리기", "🖌️", "드로잉 카페", "1분 동안 서로의 얼굴을 그리고 동시에 공개해요."),
  outing("체험", "배드민턴", "🏸", "배드민턴장", "셔틀콕을 떨어뜨리지 않고 열 번 주고받아 봐요."),
  outing("체험", "탁구", "🏓", "탁구장", "첫 점은 평소 안 쓰는 손으로 도전해요."),
  outing("야경", "별 보기", "🌠", "대전시민천문대", "관람 시간을 확인하고 보고 싶은 별자리를 골라요."),
  outing("야경", "다리 야경", "🌁", "목척교", "다리의 불빛과 물에 비친 모습을 한 장에 담아 봐요."),
  outing("야경", "도심 야경", "🌆", "보문산 전망대", "불빛 사이에서 서로 아는 건물을 찾아봐요."),
];

export function drawPool(category: DrawCategory) {
  if (Object.hasOwn(menus, category)) return menuChoices(category as Category);
  return category === "대전" ? outings : outings.filter(item => item.outing?.theme === category);
}

export type DrawHistory = Partial<Record<DrawCategory, Choice[]>>;

export function remainingChoices(category: DrawCategory, history: DrawHistory) {
  const pool = drawPool(category);
  const drawn = history[category] ?? [];
  // 새 회차 첫 추첨에만 직전 당첨을 제외하고 그 다음부터 다시 포함한다.
  const excluded = drawn.length === pool.length ? drawn.slice(-1) : drawn;
  return pool.filter(item => !excluded.includes(item));
}

export function recordDraw(history: DrawHistory, category: DrawCategory, winner: Choice): DrawHistory {
  const drawn = history[category] ?? [];
  const next = drawn.length === drawPool(category).length ? [winner] : [...drawn, winner];
  return { ...history, [category]: next };
}
