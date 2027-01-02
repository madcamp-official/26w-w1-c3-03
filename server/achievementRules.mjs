export const goals = {
  clicks: { title: "냥이와 놀기", unit: "번", levels: [10, 50, 100], detail: "고양이를 직접 눌러 보세요." },
  chats: { title: "대화 나누기", unit: "번", levels: [1, 5, 20], detail: "서로 한마디씩 나눈 방을 세요." },
  wins: { title: "게임 승리", unit: "승", levels: [1, 5, 10], detail: "승패가 있는 게임에서 이겨 보세요." },
  spins: { title: "룰렛 돌리기", unit: "번", levels: [1, 10, 30], detail: "룰렛 결과가 나오면 한 번이에요." },
};
export const secrets = {
  rebound: ["두 번 넘어져도 다시 한 판!", "한 세션에서 승패가 있는 게임 2연패 이상 직후 승리하기"],
  buffet: ["같은 메뉴만 고르지 말고 한 상 차려 봐요.", "한 세션에서 서로 다른 룰렛 결과 5개 뽑기"],
  explore: ["네 친구가 숨어 있어요.", "한 화면에서 업적 아이콘 4개 모두 누르기"],
  rapid: ["고양이에게 장난을 걸어 봐요.", "3초 안에 고양이 10번 누르기"],
  night: ["모두가 잠든 시간에 만나요.", "새벽 2시부터 5시 전에 접속하기"],
  draw: ["둘 다 잘하면 이길 수 없어요.", "틱택토에서 무승부 만들기"],
  lucky: ["룰렛이 같은 답을 고집하네요.", "같은 룰렛 결과 3번 연속 뽑기"],
  perfect: ["같은 마음이 다섯 번 이어지면?", "텔레파시 게임 5문제 모두 일치하기"],
  streak: ["한 번의 승리로는 부족해요.", "승패가 있는 게임에서 3연승하기"],
};
// Recompute from existing account or guest records so earlier progress counts too.
export function challengeList(counts, encounters) {
  const hobbies = [counts.clicks >= 25, counts.chats >= 5, counts.spins >= 5, counts.wins >= 2];
  const rows = [
    ["neighbors", "서로 다른 고양이 3종 만나기", encounters.filter(n => n > 0).length, 3],
    ["reunion", "같은 고양이를 3번 만나기", Math.max(0, ...encounters), 3],
    ["variety", "냥이 25번 누르기 · 대화 5번 · 룰렛 5번 · 게임 2승", hobbies.filter(Boolean).length, 4],
    ["detective", "히든 업적 3개 발견하기", new Set(counts.secrets).size, 3],
    ["club", "고양이 6종을 각각 2번 이상 만나기", encounters.filter(n => n >= 2).length, 6],
    ["strategist", "승패가 있는 게임에서 합계 20승하기", counts.wins, 20],
    ["host", "서로 한마디씩 나눈 대화방 50개 만들기", counts.chats, 50],
    ["gourmet", "룰렛 결과 50번 확인하기", counts.spins, 50],
  ];
  return rows.map(([id, detail, value, target]) => ({
    id, detail, value: Math.min(value, target), target, earned: value >= target,
  }));
}

export function titleList(counts, complete, challenges = challengeList(counts, [])) {
  const regular = [
    ["first", "첫 대화 나누기", counts.chats >= 1],
    ["social", "대화 5번 나누기", counts.chats >= 5],
    ["talk", "대화 10번 나누기", counts.chats >= 10],
    ["radio", "대화 20번 나누기", counts.chats >= 20],
    ["paw", "고양이 10번 누르기", counts.clicks >= 10],
    ["cat", "고양이 100번 누르기", counts.clicks >= 100],
    ["purr", "고양이 300번 누르기", counts.clicks >= 300],
    ["rookie", "승패가 있는 게임에서 첫 승리", counts.wins >= 1],
    ["master", "게임 합계 10승", counts.wins >= 10],
    ["champ", "게임 합계 30승", counts.wins >= 30],
    ["taster", "룰렛 10번 돌리기", counts.spins >= 10],
    ["chef", "룰렛 30번 돌리기", counts.spins >= 30],
    ["allround", "기본 업적 12단계 모두 달성", (Object.keys(goals)).every(id =>
      counts[id] >= Math.max(...goals[id].levels))],
    ["collector", "고양이 도감 완성하기", complete],
  ];
  return [
    ...challenges,
    ...regular.map(([id, detail, earned]) => ({ id, detail, earned })),
    ...(Object.keys(secrets)).map(id => ({
      id, detail: secrets[id][1], earned: !!counts.secrets?.includes(id),
    })),
  ];
}
