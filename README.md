# 몰입 냥이 (flow cat)

몰입캠프에서 만나는 2분 익명 채팅. 로그인 없이 버튼 한 번으로 두 사람이 연결되어 1:1로 대화하고, 대화 중에 미니게임도 함께 할 수 있는 모바일 웹이다.

- **2분 채팅:** 고양이 이름을 별명으로 받아 2분 동안 대화한다.
- **미니게임:** 채팅하면서 틱택토, 오목, 텔레파시 게임, 숫자야구, 단어 맞추기, 상대 맞추기, 다트, 요트 다이스, 공동 룰렛을 한다. 게임 중에는 채팅 시간이 멈춘다.
- **혼자 하는 게임:** 홈에서 여섯 가지 게임과 오늘의 단어를 하고 랭킹에 기록을 올린다.
- **몰캠 게시판:** 로그인 없이 글, 댓글, 이모지 반응을 남긴다.
- **냥이 도감:** 대화를 나눈 상대의 고양이를 모은다. 모두 12종이다.
- **업적과 칭호:** 대화, 게임, 룰렛 등으로 업적을 달성하고, 얻은 칭호를 상대에게 보여 준다. 업적으로 얻은 소품으로 고양이를 꾸민다.
- **룰렛:** 점심, 저녁, 술과 안주, KAIST 근처 식당, 대전 놀거리를 골라 준다.

> 프로젝트 초기 이름이 Campfire여서 패키지 이름, DB 파일 이름, 서버 로그에는 `campfire`가 남아 있다.

**목차:** [팀원](#팀원) · [기획안](#기획안) · [기능 명세서](#기능-명세서) · [IA 및 화면 설계서](#ia-및-화면-설계서) · [DB 스키마](#db-스키마) · [API 문서](#api-문서) · [배포 결과물](#배포-결과물) · [회고 문서](#회고-문서)

## 공통과제 I : 웹 기반 프로젝트 (2~3인 1팀)

**목적:** 공통 과제를 함께 수행하며 웹 개발의 전체 흐름을 빠르게 익히고 협업에 적응하기

**결과물:** 기획부터 배포까지 완료된 웹 서비스와 관련 문서 일체

---

## 팀원

| 이름 | 학교 | GitHub | 역할 |
|---|---|---|---|
| (작성 예정) | (작성 예정) | (작성 예정) | A |
| (작성 예정) | (작성 예정) | (작성 예정) | B |
| (작성 예정) | (작성 예정) | (작성 예정) | C |

---

## 기획안

- **주제:** 로그인 없이 바로 시작하는 1:1 익명 채팅 모바일 웹
- **목적:** 가입이나 프로필 작성 없이, 버튼 한 번으로 처음 만난 사람과 부담 없이 대화할 수 있게 한다.
- **예상 사용자:** 개인 정보를 드러내지 않고 새로운 사람과 가볍게 대화하고 싶은 몰입캠프 참가자
- **핵심 기능:**
  - 대기 중인 두 사람을 연결하는 익명 매칭
  - 고양이 별명으로 주고받는 2분 실시간 채팅
  - 첫마디와 대화 주제 추천
  - 채팅하면서 즐기는 1:1 미니게임
- **팀원별 역할:**

| 역할 | 담당 |
|---|---|
| A | 서버: 대기열, 매칭, 방 관리, 메시지 전달, 대화 기록, 운영 DB |
| B | 화면: 홈, 대기, 대화 |
| C | 연결: 소켓 이벤트와 화면 상태 관리, 개발 환경, 빌드와 자동 배포, 미니게임, 오늘의 단어, 랭킹 |

### 개발 일정

| 날짜 | 목표 |
|---|---|
| Day 1 | (작성 예정) |
| Day 2 | (작성 예정) |
| Day 3 | (작성 예정) |
| Day 4 | (작성 예정) |
| Day 5 | (작성 예정) |
| Day 6 | (작성 예정) |
| Day 7 | (작성 예정) |

---

## 기능 명세서

아래 기능은 모두 구현되어 있다.

### 매칭

| 기능 | 설명 | 우선순위 |
|---|---|---|
| 연결 시작 | 로그인 없이 "랜덤으로 연결하기"를 눌러 상대를 찾는다. | 필수 |
| 매칭 | 기다린 순서대로 두 사람을 연결한다. 같은 브라우저의 탭끼리는 연결하지 않는다. 이전 상대를 다시 만날 수 있다. | 필수 |
| 고양이 별명 | 고양이 12종의 이름 중 하나를 별명으로 받는다. 한 방의 두 사람은 별명이 서로 다르다. | 필수 |
| 대기 취소 | 상대를 찾는 중에 취소하고 홈으로 돌아간다. | 필수 |
| 계속 기다리기 | 60초 동안 상대가 없으면 계속 기다릴지 묻는다. 그동안에도 대기열에는 남아 있다. | 선택 |

### 채팅

| 기능 | 설명 | 우선순위 |
|---|---|---|
| 메시지 | 실시간으로 주고받는다. 앞뒤 공백을 제거하며 빈 메시지는 보낼 수 없다. 한 번에 500자까지 보낼 수 있다. | 필수 |
| 2분 타이머 | 2분이 지나면 서버가 양쪽 대화를 함께 끝낸다. 30초와 10초가 남으면 알려 준다. | 필수 |
| 나가기 | 확인창에서 "나가기"를 누르면 대화가 끝난다. 끝난 방에는 다시 들어갈 수 없다. | 필수 |
| 상대 퇴장 안내 | 상대가 나가거나 연결이 끊기면 결과 화면에서 알려 준다. | 필수 |
| 새 상대 찾기 | 결과 화면에서 바로 다음 상대를 찾는다. 새 대화 화면에는 이전 메시지가 보이지 않는다. | 필수 |
| 한 번 더 대화 | 대화가 끝난 뒤 30초 안에 둘 다 동의하면 같은 상대와 새 방에서 2분 더 대화한다. 이전 메시지와 게임은 이어지지 않는다. | 선택 |
| 대화 기록 | 방, 두 사람의 별명, 시작과 종료 시각, 메시지 수를 DB에 저장한다. 메시지 내용은 저장하지 않는다. | 필수 |
| 추천 인사 | 첫마디 3개 중 하나를 누르면 바로 전송된다. 직접 쓸 수도 있다. | 선택 |
| 추천 주제 | 두 사람에게 같은 주제를 보여 준다. 누구나 바꿀 수 있고, 9개가 모두 나올 때까지 겹치지 않는다. | 선택 |
| 입력 중 표시 | 상대가 입력하고 있는지만 보여 준다. 작성 중인 내용은 보내지 않는다. | 선택 |

### 미니게임

입력창 옆 **게임**에서 고르면 상대에게 초대가 간다. 상대가 **같이 하기**를 누르면 시작한다.

| 게임 | 규칙 |
|---|---|
| 틱택토 | 3×3 판에서 세 칸을 먼저 이으면 이긴다. 같은 빈칸을 빠르게 두 번 누르거나, 빈칸을 고른 뒤 "X 놓기"(또는 "O 놓기")를 눌러 둔다. |
| 오목 | 15×15 판 중앙에 흑이 먼저 둔다. 흑은 정확히 다섯 돌, 백은 다섯 돌 이상을 이으면 이긴다. 흑의 33·44·장목은 빨간 X로 표시해 착수를 막는다. 흑이 동시에 오목을 완성하면 승리가 우선한다. 같은 자리를 빠르게 두 번 누르거나, 자리를 고른 뒤 "여기에 두기"를 누르면 돌을 놓는다. |
| 텔레파시 게임 | "짜장 vs 짬뽕" 같은 문제 60개 중 무작위로 나온 다섯 개에서 상대와 같은 것을 고른다. 둘 다 골라야 선택이 공개되고, 마지막에 일치율을 보여 준다. 승패는 없다. |
| 숫자야구 | 1~9 중 서로 다른 숫자 세 개를 두 사람이 동시에 맞힌다. 자리까지 맞으면 스트라이크(S), 숫자만 맞으면 볼(B)이다. 먼저 맞힌 사람이 이기고, 3분 안에 아무도 못 맞히면 무승부다. 진행 중에는 상대가 몇 번 던졌는지만 보이고, 끝나면 정답과 두 사람의 기록을 공개한다. |
| 단어 맞추기 | 자음과 모음으로 나누면 5칸이 되는 단어 하나를 두 사람이 동시에 맞힌다. "수박"은 `ㅅㅜㅂㅏㄱ`으로 입력하고, ㄲ은 `ㄱㄱ`, ㅐ는 `ㅏㅣ`처럼 나눈다. 자리까지 맞으면 초록, 자리가 다르면 노랑, 정답에 없으면 회색이다. 승패, 제한 시간, 공개 규칙은 숫자야구와 같다. |
| 상대 맞추기 | 각자 자기 성별, 분반, MBTI, 이름을 먼저 입력하고, 대화로 상대의 정답을 알아낸다. 둘 다 동의하고 준비해야 시작하며 항목마다 한 번씩 번갈아 답한다. 답하면 맞았는지 바로 보이고, 많이 맞힌 사람이 이긴다. 입력은 2분, 답하기는 차례마다 1분이다. 입력한 정답은 저장하지 않고 틀려도 알려 주지 않는다. |
| 다트 | 다트를 잡고 위로 쓸어 던진다. 쓸어 올린 방향이 좌우를, 빠르기가 높낮이를 정한다. 점수는 가운데부터 50, 30, 20, 10, 5점이고 판을 벗어나면 0점이다. 번갈아 세 발씩 던져 합계가 높은 사람이 이긴다. 한 발에 15초이며, 시간 안에 던지지 못하면 패배한다. |
| 요트 다이스 | 주사위 5개를 한 차례에 세 번까지 굴려 족보 12개를 하나씩 채운다. 굴릴 때마다 남길 주사위를 고른다. 번갈아 채워 합계가 높은 사람이 이긴다. 굴리거나 기록할 때마다 30초이며, 시간을 넘기면 패배한다. |
| 공동 룰렛 | 음식이나 놀거리를 세 개씩 골라 여섯 칸짜리 룰렛을 함께 돌린다. 둘 다 고르기 전에는 상대가 고른 것이 보이지 않는다. 60초 안에 돌리지 않으면 대화로 돌아간다. 승패는 없다. |

- 틱택토와 오목은 초대한 사람이 X 또는 흑돌로 먼저 둔다. 틱택토는 한 수에 5초가 주어지고, 오목은 초대하는 사람이 5초, 10초, 15초 중에서 고른다. 초대받은 사람은 수락하기 전에 고른 시간을 보고, 한 판 더 할 때도 같은 시간을 쓴다. 채팅방을 열어도 시간은 계속 흐르며, 시간 안에 두지 못하면 패배한다.
- 틱택토, 오목, 숫자야구, 단어 맞추기는 수락한 뒤 3초를 세고 시작한다. 세는 동안에는 두거나 추측할 수 없고 제한 시간도 줄지 않는다.
- 게임이 진행되는 동안 채팅 시간이 멈추고, 게임이 끝나면 남은 시간부터 다시 흐른다. 초대 대기 중에는 최대 10초간 시간이 멈춘다. 이후에는 초대가 유지되며 시간이 흐른다. 최종 결과를 보는 동안에도 시간이 흐른다.
- 게임판 아래 채팅창에서 바로 메시지를 주고받을 수 있고, 채팅창을 펼칠 수도 있다. 게임판을 접고 채팅으로 돌아가도 게임은 계속된다.
- 게임판을 연 채 게임 중이거나 결과를 볼 때 입력창 옆 **고양이 버튼**을 누르면 이모지나 "👏 나이스" 같은 짧은 반응 12종을 바로 보낼 수 있다. 내 반응과 상대 반응 모두 대화창에 말풍선으로 남고, DB에는 저장하지 않는다.
- 게임 결과는 대화창에 카드로 남아 대화 중에 다시 볼 수 있고, DB에는 저장하지 않는다.
- 상대를 기다리는 동안 대기 화면에서 **생선 받기**와 **숫자야구**를 혼자 할 수 있다. 브라우저에서만 진행하고 기록은 남기지 않는다. 매칭되면 바로 끝나고 채팅으로 넘어간다.
- 홈의 **혼자 하는 미니게임**에서는 상대가 있어야 하는 게임(텔레파시, 상대 맞추기, 공동 룰렛)을 뺀 나머지를 혼자 한다. 틱택토와 오목은 컴퓨터를 상대로 이긴 판 수, 숫자야구와 단어 맞추기는 맞히는 데 걸린 시간, 다트와 요트 다이스는 점수를 겨룬다. 혼자 할 때도 3초를 센 뒤 시작하고, 오목은 시작하기 전에 한 수의 시간(5초, 10초, 15초)을 고른다. 최고 기록은 브라우저에 저장하고 업적의 승리에는 넣지 않는다.
- **오늘의 단어**는 모두 같은 단어를 하루에 한 번 맞히는 단어 맞추기다. 한국 시간 밤 12시에 단어가 바뀐다. 중간에 나가도 그날 안에는 이어서 할 수 있다. 로그인했으면 맞히자마자 아이디로 랭킹에 오르고, 아니면 이름(12자까지)을 적고 등록을 눌러야 오른다. 랭킹은 등록한 순서가 아니라 먼저 맞힌 순서이며 맞힌 시각, 걸린 시간, 도전 횟수가 모두에게 보인다. 손님으로 맞힌 뒤 로그인하고 다시 열면 아이디로 바뀐다. 맞힌 사람들의 평균 도전 횟수와 평균 걸린 시간은 시작하기 전에도 보인다. 관리자는 랭킹과 평균에서 뺀다.
- 혼자 하는 **다트, 요트 다이스, 숫자야구, 단어 맞추기**는 한 판이 끝날 때마다 전체 화면으로 **랭킹**을 보여 준다. 숫자야구와 단어 맞추기는 맞히는 데 걸린 시간이 짧은 순서이며, 정답 보기로 끝낸 판은 올리지 않는다. 로그인했으면 기록이 아이디로 바로 오르고, 아니면 원하는 이름(12자까지)을 적고 등록을 눌러야 오르며 손님 표시가 붙는다. 사람마다 최고 기록 하나만 남고, 같은 기록은 먼저 올린 사람이 앞선다. 관리자는 랭킹에서 뺀다. 숫자야구와 단어 맞추기의 랭킹이 생기기 전에 브라우저에 남은 최고 기록은 그 브라우저에서 처음 로그인한 회원의 기록으로 한 번 올린다.

### 부가 기능

| 기능 | 설명 |
|---|---|
| 냥이 도감 | 서로 한마디씩 주고받으면 상대의 고양이가 등록된다. 빠른 반응은 한마디로 치지 않는다. 처음 만난 날과 만난 횟수를 볼 수 있다. 로그인하지 않으면 브라우저에, 로그인하면 계정에 저장된다. 로그인할 때 브라우저의 도감을 계정에 합치고, 로그아웃하면 브라우저의 도감을 비운다. |
| 업적 | 고양이 누르기, 대화, 게임 승리(승패가 있는 게임), 룰렛 네 가지에 각각 3단계 목표가 있다. 여러 조건을 채우는 도전과제 8종과 힌트만 보고 찾아내는 히든 업적 9종도 있다. 도감처럼 로그인하지 않으면 브라우저에, 로그인하면 계정에 저장된다. |
| 칭호 | 일반 14종, 도전과제 8종, 히든 업적 9종으로 모두 31종이다. 하나를 장착하면 상대의 대화 화면에서 내 별명 아래에 표시되고, 대화 중에 바꾸면 바로 반영된다. 장착한 칭호는 계정이 아니라 기기에 저장된다. |
| 냥이 옷장 | 업적 횟수를 채우면 머리, 얼굴, 목에 다는 소품 36종을 얻는다. 로그인하면 꾸밀 수 있고, 꾸민 모습은 대화 상대에게도 보인다. 고른 소품은 기기에 저장된다. |
| 메뉴 룰렛 | 전체 36개, 점심 18개, 저녁 18개, 술 18종 중에서 고르거나, **맞춤**에서 직접 고른 메뉴로 돌린다. 한 번 나온 메뉴는 종류별로 모두 나올 때까지 빠진다. 룰렛 화면을 나가면 뽑은 기록은 초기화된다. 술은 종류마다 안주 5개를 겹치지 않게 추천한다. |
| 맛집 룰렛 | 학식과 태울관, 카이마루 푸드코트, 교내 간편식, 어은동, 궁동에서 각각 식당 6곳을 돌린다. 식당 정보 링크와 대화 질문도 보여 준다. |
| 놀거리 룰렛 | 대전의 산책, 실내, 체험, 야경 장소를 7곳씩 모두 28곳에서 고른다. 결과에서 같이 갈 사람을 구하는 게시판 글을 바로 쓸 수 있다. |
| 몰캠 게시판 | 같이해요, 질문, 잡담, 홍보로 나눠 글을 쓴다. 로그인하지 않아도 되고 작성자는 모두 "몰입냥이"로 보인다. 글에는 사진 한 장을 붙일 수 있고 댓글, 답글, 이모지 6종을 달 수 있다. 내가 쓴 글과 댓글은 고치거나 지울 수 있다. 로그인하지 않고 쓴 글은 쓴 브라우저에서만 관리할 수 있다. |
| 고양이 반응 | 고양이를 누르면 표정과 그림이 바뀐다. |
| 회원가입·로그인 | 선택 사항이다. 로그인해도 채팅은 익명이며, 채팅 기록은 계정과 연결되지 않는다. |
| 관리자 페이지 | 실시간 현황, 일별·시간대별 이용 통계, 게임별 플레이 수, 회원 목록, 관리 작업 기록, 서버 상태, 브라우저 오류를 본다. 통계를 CSV로 저장하고, 회원의 로그인을 해제하고, 자기 비밀번호를 바꿀 수 있다. 게시판에서는 다른 사람의 글과 댓글을 지울 수 있다. |

### 지원하지 않는 기능

- 지난 대화 보기: 메시지 내용을 저장하지 않으며 조회 화면과 API도 없다.
- 끊긴 대화 이어하기, 공개 프로필, 신고

---

## IA 및 화면 설계서

### 서비스 구조 (IA)

페이지를 이동하지 않고 한 페이지 안에서 상태에 따라 화면이 바뀐다. 관리자 페이지만 주소가 따로 있다.

```mermaid
flowchart TD
    home["홈"]
    waiting["대기"]
    chatting["대화 + 미니게임"]
    result["결과"]
    album["냥이 도감"]
    achievements["업적 · 칭호"]
    closet["냥이 옷장"]
    lunch["메뉴 · 맛집 · 놀거리 룰렛"]
    board["몰캠 게시판"]
    solo["혼자 하는 미니게임 · 오늘의 단어 · 랭킹"]
    account["로그인 · 회원가입"]
    admin["관리자 페이지"]

    home -->|랜덤으로 연결하기| waiting
    waiting -->|취소| home
    waiting -->|매칭됨| chatting
    chatting -->|나가기, 상대 퇴장, 2분 경과, 연결 끊김| result
    result -->|새 상대 찾기| waiting
    result -->|홈으로| home
    result -->|새로 만난 고양이| album
    home <--> album
    album -->|새 친구 만나러 가기| waiting
    home <--> lunch
    lunch -->|같이 갈 사람 구하기| board
    home <--> board
    home <--> solo
    home -->|프로필| achievements
    home -->|프로필| closet
    album --> closet
    home <--> account
    home -->|관리자만| admin
```

휴대폰의 뒤로가기는 한 단계 위 화면으로 이동한다. 대화 중에는 펼친 채팅창과 게임판을 차례로 접고, 그다음 나가기 확인창을 연다.

### 연결이 끊겼을 때

| 끊긴 시점 | 처리 |
|---|---|
| 연결 중, 대기 중 | 약 30초 동안 다시 연결해 대기열에 등록한다. 실패하면 안내 화면을 보여 주고 다시 시도할 수 있게 한다. 관리자가 로그인 세션을 종료했으면 다시 연결하지 않고 안내한다. |
| 대화 중 | 결과 화면으로 이동한다. 이전 대화는 이어갈 수 없다. 상대에게는 퇴장으로 알린다. |
| 홈, 결과 화면 | 안내 없이 15초 간격으로 연결을 복구한다. |

새로고침과 창 닫기도 퇴장으로 처리한다.

앱의 첫 화면을 열지 못하면 한 번만 자동으로 다시 불러오고, 그래도 실패하면 안내를 보여 준다.

### 페이지별 화면 설계

휴대폰 세로 화면을 기준으로 한다.

| 화면 | 주요 UI 요소 | 사용자 행동 |
|---|---|---|
| 홈 | 고양이 그림, "랜덤으로 연결하기", 프로필(칭호, 업적, 옷장), 로그인, 냥이 도감, 몰캠 게시판, 룰렛, 미니게임 버튼 | 상대를 찾거나 부가 기능을 연다. |
| 대기 | 대기 시간, 고양이의 한마디, 혼자 하는 게임 2종, "연결 취소" | 게임을 하며 기다리거나 취소한다. |
| 매칭 완료 | 두 사람의 고양이와 별명, "대화 시작하기" | 버튼을 누르거나 2초 뒤 자동으로 대화 화면에 들어간다. |
| 대화 | 상대 별명과 칭호, 남은 시간, 추천 주제, 추천 인사, 메시지 목록, 입력창, "게임", "나가기" | 메시지를 주고받고 게임에 초대한다. |
| 미니게임 | 게임 선택, 초대, 게임판, 결과, 빠른 반응, 펼칠 수 있는 채팅창 | 게임을 하면서 채팅한다. "채팅방"을 누르면 게임판을 접는다. |
| 결과 | 종료 이유, 대화한 시간, 새로 만난 고양이, "새 상대 찾기", "홈으로" | 30초 안에 둘 다 동의하면 같은 상대와 새 방에서 2분 더 대화한다. 새 상대를 찾거나 홈으로 갈 수도 있다. |
| 냥이 도감 | 모은 수, 고양이 목록, 고양이별 카드 | 만난 고양이를 살펴본다. |
| 업적 | "기본", "도전", "히든", "칭호" 탭, 단계별 진행도 | 진행도를 확인하고 칭호를 장착한다. |
| 냥이 옷장 | 모은 소품, 머리·얼굴·목 선택, 미리 보기 | 얻은 소품으로 고양이를 꾸미고 저장한다. |
| 룰렛 | "뭐 먹을까냥?", "뭐 할까냥?" 탭, 종류 선택, 룰렛, 결과와 대화 질문 | 룰렛을 돌리고 원하는 순간에 멈춘다. |
| 몰캠 게시판 | 분류, 글 목록, 글과 사진, 댓글과 답글, 이모지 | 글을 읽고 쓰며 반응을 남긴다. |
| 혼자 하는 미니게임 | 게임 6종, 오늘의 단어, 최고 기록, 랭킹 | 혼자 게임을 하고 기록을 랭킹에 올린다. |
| 로그인 · 회원가입 | 아이디, 비밀번호 입력창 | 가입한 뒤 로그인한다. |
| 관리자 | 실시간 현황, "이용 통계", "회원 관리", "계정 보안", "서버 상태", "브라우저 오류" 탭 | 통계와 오류를 확인하고 회원의 로그인 상태를 관리한다. |

<!-- TODO(B): 와이어프레임 이미지 또는 Figma 링크 -->

---

## DB 스키마

`DB_DRIVER` 환경 변수로 저장소를 고른다. 어느 쪽이든 API와 화면은 같다.

| 환경 | `DB_DRIVER` | 저장소 |
|---|---|---|
| 로컬 개발 (기본값) | `sqlite` | Node.js에 내장된 `node:sqlite`를 쓰는 SQLite 파일 하나 |
| 운영 | `dynamodb-split` | 기능별로 나눈 Amazon DynamoDB 테이블 23개 |

이전 운영 방식인 단일 테이블 `dynamodb`도 코드에 남아 있다.

아래는 SQLite 기준이다. 서버를 시작하면 테이블이 자동으로 만들어지며, 전체 정의는 [server/db/schema.sql](server/db/schema.sql)에 있다. DynamoDB의 키와 차이점은 [server/ops/SPLIT-TABLE-KEYS.md](server/ops/SPLIT-TABLE-KEYS.md)에 있다.

```mermaid
erDiagram
    rooms ||--|{ participants : "참여"
    rooms ||--o{ messages : "예전 메시지"
    participants ||--o{ messages : "예전 메시지"
    accounts ||--o{ sessions : "로그인"
    accounts ||--o| administrators : "권한"
    accounts ||--o| account_activity : "이력"
    accounts ||--o{ cat_album : "수집"
    accounts ||--o{ album_imports : "도감 합치기"
    accounts ||--o{ album_encounters : "만남 요청"
    accounts ||--o{ achievement_counts : "업적 횟수"
    accounts ||--o{ achievement_secrets : "히든 업적"
    accounts |o--o{ daily_plays : "오늘의 단어"
    daily_words ||--o{ daily_plays : "하루의 정답 (외래키 없음)"
    daily_plays ||--o| daily_names : "손님이 등록한 이름"
    accounts |o--o{ game_scores : "게임 랭킹 (외래키 없음)"
    board_entries ||--o{ board_entries : "댓글"
    board_entries ||--o{ board_reactions : "이모지"
    board_entries ||--o| board_reply_targets : "답글 대상"
    board_entries ||--o| board_photos : "사진"
    client_errors ||--o| album_error_details : "도감 오류"

    rooms {
        INTEGER id PK
        INTEGER started_at
        INTEGER ended_at
        INTEGER message_count
    }
    participants {
        INTEGER id PK
        INTEGER room_id FK
        TEXT client_id_hash
        TEXT nickname
    }
    messages {
        INTEGER id PK
        INTEGER room_id FK
        INTEGER participant_id FK
        TEXT text
        INTEGER sent_at
    }
    accounts {
        TEXT username PK
        BLOB salt
        BLOB password_hash
    }
    administrators {
        TEXT username PK, FK
    }
    sessions {
        TEXT token_hash PK
        TEXT username FK
        INTEGER expires_at
    }
    account_activity {
        TEXT username PK, FK
        INTEGER registered_at
        INTEGER last_login
    }
    cat_album {
        TEXT username PK, FK
        INTEGER cat PK
        INTEGER first_met
        INTEGER encounters
        INTEGER unread
    }
    album_imports {
        TEXT digest PK
        TEXT username FK
    }
    album_encounters {
        TEXT username PK, FK
        TEXT request_id PK
        INTEGER created_at
    }
    achievement_counts {
        TEXT username PK, FK
        TEXT source PK
        INTEGER clicks
        INTEGER wins
        INTEGER spins
    }
    achievement_secrets {
        TEXT username PK, FK
        TEXT secret PK
    }
    daily_words {
        TEXT day PK
        TEXT word
    }
    daily_plays {
        TEXT day PK
        TEXT browser PK
        TEXT username FK
        INTEGER started_at
        INTEGER guessed_at
        INTEGER solved_at
        TEXT guesses
    }
    daily_names {
        TEXT day PK, FK
        TEXT browser PK, FK
        TEXT name
    }
    game_scores {
        TEXT game PK
        TEXT owner PK
        TEXT name
        INTEGER member
        INTEGER score
        INTEGER created_at
    }
    game_plays {
        TEXT day PK
        TEXT mode PK
        TEXT game PK
        INTEGER plays
    }
    board_entries {
        INTEGER id PK
        INTEGER parent FK
        TEXT category
        TEXT title
        TEXT body
        TEXT author
        INTEGER cat
        INTEGER created
    }
    board_reactions {
        INTEGER entry PK, FK
        TEXT author PK
        TEXT emoji PK
    }
    board_reply_targets {
        INTEGER id PK, FK
        INTEGER reply_to
    }
    board_photos {
        INTEGER id PK, FK
        TEXT photo
    }
    admin_events {
        INTEGER id PK
        INTEGER created_at
        TEXT actor
        TEXT action
        TEXT target
    }
    client_errors {
        INTEGER id PK
        INTEGER created_at
        TEXT kind
        INTEGER retry
        TEXT build
        TEXT browser
        INTEGER line
        INTEGER column_no
    }
    album_error_details {
        INTEGER error_id PK, FK
        TEXT operation
        INTEGER status
        TEXT reason
        INTEGER retries
    }
    server_events {
        INTEGER id PK
        INTEGER created_at
        TEXT area
        TEXT operation
        TEXT code
    }
```

모든 시각은 밀리초 단위 정수(`Date.now()`)다.

**rooms** — 매칭으로 만들어진 대화방

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | INTEGER | PK | 대화방 번호 |
| `started_at` | INTEGER | NOT NULL | 매칭된 시각 |
| `ended_at` | INTEGER | NULL 가능, `started_at` 이상 | 대화가 끝난 시각. 대화 중이면 비어 있다. |
| `message_count` | INTEGER | NOT NULL, 기본값 0 | 이 방에서 주고받은 메시지 수 |

**participants** — 대화방에 참여한 사람. 방마다 두 명이다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | INTEGER | PK | 참여자 번호 |
| `room_id` | INTEGER | FK → `rooms.id`, NOT NULL | 참여한 대화방 |
| `client_id_hash` | TEXT | NOT NULL, 64자리 16진수 | 브라우저 ID의 SHA-256 해시 |
| `nickname` | TEXT | NOT NULL, 1~30자, 방 안에서 중복 불가 | 이 방에서 쓴 별명 |

**messages** — 예전에 저장한 메시지. 지금은 새 메시지를 저장하지 않는다. 2027-01-02에 저장을 멈추기 전의 내용은 아직 지우지 않았고, 운영에서는 이전 DynamoDB 테이블에 남아 있다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | INTEGER | PK | 메시지 번호 |
| `room_id` | INTEGER | FK → `rooms.id`, NOT NULL | 메시지가 속한 대화방 |
| `participant_id` | INTEGER | FK → `participants.id`, NOT NULL | 보낸 사람. 같은 방의 참여자여야 한다. |
| `text` | TEXT | NOT NULL, 1~500자 | 메시지 내용 |
| `sent_at` | INTEGER | NOT NULL | 보낸 시각 |

**accounts** — 회원

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `username` | TEXT | PK, 대소문자 구분 없음 | 아이디 |
| `salt` | BLOB | NOT NULL | 비밀번호 해시에 쓰는 임의 값 |
| `password_hash` | BLOB | NOT NULL | scrypt로 만든 비밀번호 해시 |

**administrators** — 관리자 권한이 있는 회원

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `username` | TEXT | PK, FK → `accounts.username` | 관리자 아이디 |

**sessions** — 로그인 상태

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `token_hash` | TEXT | PK | 세션 토큰의 SHA-256 해시 |
| `username` | TEXT | FK → `accounts.username`, NOT NULL | 로그인한 회원 |
| `expires_at` | INTEGER | NOT NULL | 만료 시각. 로그인하고 7일 뒤다. |

**account_activity** — 가입일과 최근 로그인. 가입하거나 로그인하면 트리거가 기록한다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `username` | TEXT | PK, FK → `accounts.username` | 회원 아이디 |
| `registered_at` | INTEGER | NULL 가능 | 가입한 시각. 이 테이블이 생기기 전에 가입했다면 비어 있다. |
| `last_login` | INTEGER | NULL 가능 | 마지막으로 로그인한 시각 |

**cat_album** — 회원이 모은 고양이. `username`과 `cat`을 묶어 기본 키로 쓴다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `username` | TEXT | PK, FK → `accounts.username`, NOT NULL | 회원 아이디 |
| `cat` | INTEGER | PK, NOT NULL | 고양이 번호(0~11) |
| `first_met` | INTEGER | NOT NULL | 처음 만난 시각 |
| `encounters` | INTEGER | NOT NULL, 1 이상 | 만난 횟수 |
| `unread` | INTEGER | NOT NULL | 아직 카드를 열어 보지 않았으면 1 |

**album_imports** — 계정에 합친 브라우저 도감의 기록. 같은 도감을 두 번 더하지 않도록 한다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `digest` | TEXT | PK | 아이디와 도감 내용으로 만든 SHA-256 해시 |
| `username` | TEXT | FK → `accounts.username`, NOT NULL | 회원 아이디 |

**album_encounters** — 최근에 처리한 만남 요청. 재전송된 요청을 두 번 세지 않도록 7일간 보관한다. `username`과 `request_id`를 묶어 기본 키로 쓴다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `username` | TEXT | PK, FK → `accounts.username`, NOT NULL | 회원 아이디 |
| `request_id` | TEXT | PK, NOT NULL | 브라우저가 만남마다 만드는 임의 값 |
| `created_at` | INTEGER | NOT NULL | 요청을 처리한 시각 |

**achievement_counts** — 회원의 업적 횟수. `username`과 `source`를 묶어 기본 키로 쓰고, 회원별 합계로 달성 여부를 정한다. 대화 횟수는 `cat_album`의 만남 횟수로 센다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `username` | TEXT | PK, FK → `accounts.username`, NOT NULL | 회원 아이디 |
| `source` | TEXT | PK, NOT NULL | 횟수를 센 브라우저가 만든 임의 값. 로그인 중에는 탭마다 다르다. |
| `clicks` | INTEGER | NOT NULL | 고양이를 누른 횟수 |
| `wins` | INTEGER | NOT NULL | 승패가 있는 게임에서 이긴 횟수 |
| `spins` | INTEGER | NOT NULL | 룰렛을 돌린 횟수 |

**achievement_secrets** — 회원이 찾은 히든 업적. `username`과 `secret`을 묶어 기본 키로 쓴다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `username` | TEXT | PK, FK → `accounts.username`, NOT NULL | 회원 아이디 |
| `secret` | TEXT | PK, NOT NULL | 히든 업적 ID |

**daily_words** — 오늘의 단어의 정답

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `day` | TEXT | PK | 한국 시간 날짜(`YYYY-MM-DD`) |
| `word` | TEXT | NOT NULL | 그날의 단어 |

**daily_plays** — 오늘의 단어 참여 기록. `day`와 `browser`를 묶어 기본 키로 쓴다. 한 계정은 하루에 기록 하나만 가진다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `day` | TEXT | PK, NOT NULL | 한국 시간 날짜 |
| `browser` | TEXT | PK, NOT NULL | 오늘의 단어 전용 쿠키의 해시 |
| `username` | TEXT | FK → `accounts.username`, NULL 가능 | 회원 아이디. 로그인하지 않았으면 비어 있다. |
| `started_at` | INTEGER | NOT NULL | 시작한 시각 |
| `guessed_at` | INTEGER | NULL 가능 | 마지막으로 추측한 시각 |
| `solved_at` | INTEGER | NULL 가능 | 맞힌 시각 |
| `guesses` | TEXT | NOT NULL | 추측한 자모의 JSON 배열 |

**daily_names** — 로그인하지 않고 맞힌 사람이 랭킹에 등록한 이름

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `day`, `browser` | TEXT | PK, FK → `daily_plays` | 참여 기록 |
| `name` | TEXT | NOT NULL | 랭킹에 보이는 이름 |

**game_scores** — 혼자 하는 게임 네 개의 랭킹. `game`과 `owner`를 묶어 기본 키로 쓰며 사람마다 최고 기록 하나만 둔다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `game` | TEXT | PK, NOT NULL | `darts`, `yacht`, `baseball`, `word` |
| `owner` | TEXT | PK, NOT NULL | 회원은 `account:아이디`, 손님은 `browser:쿠키의 해시:이름` |
| `name` | TEXT | NOT NULL | 랭킹에 보이는 이름 |
| `member` | INTEGER | NOT NULL | 회원이면 1 |
| `score` | INTEGER | NOT NULL, 1 이상 | 다트와 요트 다이스는 점수, 숫자야구와 단어 맞추기는 걸린 시간(ms) |
| `created_at` | INTEGER | NOT NULL | 기록한 시각 |

**game_plays** — 미니게임을 시작한 판 수. `day`, `mode`, `game`을 묶어 기본 키로 쓴다. 누가 했는지는 저장하지 않는다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `day` | TEXT | PK, NOT NULL | 한국 시간 날짜 |
| `mode` | TEXT | PK, NOT NULL | `duel`(대전) 또는 `solo`(혼자) |
| `game` | TEXT | PK, NOT NULL | 게임 종류 |
| `plays` | INTEGER | NOT NULL, 1 이상 | 시작한 판 수 |

**board_entries** — 게시판의 글과 댓글

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | INTEGER | PK | 글 또는 댓글 번호 |
| `parent` | INTEGER | FK → `board_entries.id`, NULL 가능 | 댓글이 달린 글. 글이면 비어 있다. |
| `category`, `title` | TEXT | NULL 가능 | 글의 분류와 제목. 댓글이면 비어 있다. |
| `body` | TEXT | NOT NULL | 내용 |
| `author` | TEXT | NOT NULL | 작성자를 구분하는 해시. 화면에는 보내지 않는다. |
| `cat` | INTEGER | NOT NULL | 함께 보이는 고양이 번호 |
| `created` | INTEGER | NOT NULL | 등록한 시각 |

**board_reactions** — 글과 댓글에 단 이모지. 세 필드를 묶어 기본 키로 쓴다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `entry` | INTEGER | PK, FK → `board_entries.id` | 글 또는 댓글 번호 |
| `author` | TEXT | PK, NOT NULL | 이모지를 단 브라우저의 해시 |
| `emoji` | TEXT | PK, NOT NULL | 이모지 이름 |

**board_reply_targets** — 답글이 가리키는 댓글

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | INTEGER | PK, FK → `board_entries.id` | 답글 번호 |
| `reply_to` | INTEGER | NOT NULL | 원래 댓글 번호. 원래 댓글을 지워도 답글은 남는다. |

**board_photos** — 글에 붙인 사진

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | INTEGER | PK, FK → `board_entries.id` | 글 번호 |
| `photo` | TEXT | NOT NULL | JPEG 데이터 URL |

**admin_events** — 관리 작업 기록

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | INTEGER | PK | 기록 번호 |
| `created_at` | INTEGER | NOT NULL | 작업한 시각 |
| `actor` | TEXT | NOT NULL | 작업한 관리자. 서버 명령으로 실행했으면 "서버 CLI"다. |
| `action` | TEXT | NOT NULL | `grant`(권한 부여), `demote`(권한 회수), `revoke`(로그인 해제), `password`(비밀번호 변경), `delete_post`(글 삭제), `delete_comment`(댓글 삭제) |
| `target` | TEXT | NOT NULL | 대상 아이디. 글이나 댓글을 지웠으면 그 번호 |

**client_errors** — 브라우저에서 생긴 오류. 최근 7일, 최대 5,000건만 보관한다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | INTEGER | PK | 오류 번호 |
| `created_at` | INTEGER | NOT NULL | 서버가 받은 시각 |
| `kind` | TEXT | NOT NULL | 오류 유형 |
| `retry` | INTEGER | NOT NULL | 첫 화면을 자동으로 다시 불러온 뒤 생긴 오류면 1 |
| `build` | TEXT | NULL 가능 | 화면 번들 버전 |
| `browser` | TEXT | NOT NULL | 브라우저 종류와 주 버전 |
| `line`, `column_no` | INTEGER | NOT NULL | 오류가 난 줄과 열. 알 수 없으면 0이다. |

**album_error_details** — 도감 오류의 상세 정보

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `error_id` | INTEGER | PK, FK → `client_errors.id` | 오류 번호 |
| `operation` | TEXT | NOT NULL | `load`, `meet`, `read` 중 실패한 작업 |
| `status` | INTEGER | NOT NULL | HTTP 상태 코드. 응답이 없으면 0이다. |
| `reason` | TEXT | NOT NULL | `network`, `timeout`, `http`, `response` |
| `retries` | INTEGER | NOT NULL | 재시도 횟수(0~3) |

**server_events** — 서버와 DB 오류. 최근 100건만 보관한다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | INTEGER | PK | 기록 번호 |
| `created_at` | INTEGER | NOT NULL | 오류가 난 시각 |
| `area` | TEXT | NOT NULL | `server` 또는 `db` |
| `operation` | TEXT | NOT NULL | 실패한 작업 이름 |
| `code` | TEXT | NOT NULL | 오류 코드 |

### 저장 원칙

- 브라우저 ID, 비밀번호, 세션 토큰은 해시만 저장한다. 별명은 그대로 저장한다.
- 채팅 메시지의 내용은 저장하지 않고 방마다 메시지 수만 센다.
- DB 저장에 실패해도 채팅은 계속된다. 서버 로그에는 작업 이름과 오류 코드만 남기고 메시지 내용은 남기지 않는다.
- 저장한 대화 기록을 자동으로 삭제하지 않는다. 보관 기간은 아직 정하지 않았다.
- 오류 기록에는 메시지 내용, 아이디, 브라우저 ID를 넣지 않는다.

---

## API 문서

### 실시간 이벤트 (Socket.IO)

이벤트의 타입은 [client/src/types.ts](client/src/types.ts)에 정의되어 있다.

**클라이언트 → 서버**

| 이벤트 | 데이터 | 설명 |
|---|---|---|
| `join_queue` | `{ cat, title?, outfit?, sessionId?, games?, canRepeat? }` (선택) | 대기열에 들어간다. `cat`은 화면에 보이던 고양이 번호(0~11), `title`은 장착한 칭호의 ID, `sessionId`는 `/api/auth/me`에서 받은 값, `games`는 화면이 지원하는 새 게임 목록(`baseball`, `word`, `profile`, `darts`, `yacht`)이다. `outfit`은 장착한 소품의 ID 목록이며 로그인했을 때만 반영한다. `canRepeat`이 `true`면 대화가 끝난 뒤 한 번 더 대화하는 제안을 받는다. |
| `leave_queue` | 없음 | 대기를 취소한다. |
| `send_message` | `{ text }` | 메시지를 보낸다. |
| `typing` | boolean | 입력 중인지 알린다. |
| `change_topic` | `{ revision }` | 다른 추천 주제를 요청한다. |
| `set_title` | 칭호 ID 또는 `null` | 대기하거나 대화하는 중에 칭호를 바꾼다. |
| `set_outfit` | 소품 ID 목록 | 대화 중에 고양이의 소품을 바꾼다. 로그인했을 때만 반영한다. |
| `game_action` | `{ revision, action, … }` | 게임에 초대하거나 수를 둔다. 나머지 값은 아래 표에 있다. |
| `reaction` | 반응 번호(0~11) | 빠른 반응을 보낸다. 게임 중이거나 결과가 나온 상태에서만 받고, 0.7초 안에 다시 보내면 무시한다. |
| `leave_room` | 없음 | 대화방에서 나간다. |
| `chat_again` | `{ id, accept }` | 같은 상대와 한 번 더 대화하는 제안에 동의하거나 거절한다. |

**서버 → 클라이언트**

| 이벤트 | 데이터 | 설명 |
|---|---|---|
| `waiting` | 없음 | 대기열에 등록됐다. |
| `matched` | `{ myNickname, partnerNickname, partnerTitle?, partnerOutfit?, games?, startedAt, topicOffset, againId? }` | 매칭됐다. `partnerTitle`은 상대가 장착한 칭호의 이름, `topicOffset`은 첫 추천 주제 번호, `games`는 두 화면이 모두 지원하는 새 게임 목록, `partnerOutfit`은 상대가 장착한 소품이다. `againId`는 같은 상대와 다시 만난 방에만 있다. |
| `new_message` | `{ sender: "me" \| "partner", text, sentAt }` | 새 메시지. 보낸 사람에게도 전달한다. |
| `typing` | boolean | 상대가 입력 중인지 알려 준다. |
| `topic_changed` | `{ revision, topicIndex }` | 추천 주제가 바뀌었다. |
| `game_state` | 게임 상태, 남은 채팅 시간(ms) | 게임 상태가 바뀌었다. 두 사람에게 각자의 관점으로 보낸다. |
| `reaction` | `{ sender: "me" \| "partner", index }` | 빠른 반응. 보낸 사람에게도 전달한다. |
| `room_expired` | 종료 시각(ms) | 채팅 시간이 끝났다. |
| `partner_left` | 없음 | 상대가 나갔다. |
| `partner_title` | 칭호 이름 또는 `null` | 상대가 칭호를 바꿨다. |
| `partner_outfit` | 소품 ID 목록 | 상대가 소품을 바꿨다. |
| `chat_again` | `{ id, state, remainingMs? }` | 한 번 더 대화하는 제안의 상태. `state`는 `available`, `sent`, `received`, `expired`, `closed` 중 하나다. |
| `board_post` | `{ id, category, action?, commentId?, previous? }` | 게시판에 글이 올라왔거나, 글이나 댓글이 바뀌었다. 연결된 모든 화면에 보낸다. |

- 브라우저 ID는 이벤트에 넣지 않고 연결할 때 `auth: { clientId }`로 전달한다. 형식은 UUID v4이며, 다른 형식이면 서버가 연결을 거절한다.
- `revision`은 마지막으로 받은 버전이며, 매칭 직후에는 0이다. 서버의 현재 버전과 다르면 요청을 무시하므로, 두 사람이 동시에 주제를 바꿔도 한 번만 반영된다. 텔레파시 게임의 `pick`, 숫자야구와 단어 맞추기의 오답, 상대 맞추기에서 먼저 낸 정답 입력은 버전을 올리지 않아 두 사람의 요청이 모두 반영된다.
- 잘못된 요청은 오류를 보내지 않고 무시한다. 단, `join_queue`의 `sessionId`가 이미 끝난 세션이면 연결을 끊는다.
- 화면은 `new_message`를 받았을 때만 메시지를 목록에 추가한다.
- 칭호 ID와 이름은 [server/titles.json](server/titles.json), 빠른 반응 목록은 [server/catalog.json](server/catalog.json)에 있다.

**`game_action`의 동작**

| `action` | 설명 |
|---|---|
| `invite` | `kind`(`tic`, `gomoku`, `balance`, `wheel`, `baseball`, `word`, `profile`, `darts`, `yacht`)로 게임을 골라 초대한다. `balance`는 텔레파시 게임, `wheel`은 공동 룰렛, `baseball`은 숫자야구, `word`는 단어 맞추기, `profile`은 상대 맞추기, `darts`는 다트, `yacht`는 요트 다이스다. 뒤의 다섯 게임은 `matched`의 `games`에 있을 때만 받는다. 오목은 `turnSeconds`(5, 10, 15)로 한 수의 시간을 함께 보낸다. 없으면 5초이고 다른 값이면 초대를 무시한다. |
| `accept` | 초대를 수락한다. |
| `cancel` | 초대를 취소하거나 거절한다. |
| `move` | 틱택토와 오목에서 `at` 위치에 둔다. 왼쪽 위부터 0으로 센다. |
| `pick` | 텔레파시 게임에서 `at`(0 또는 1)을 고른다. 한 문제에 10초이며, 선택이 공개되거나 시간이 지나면 서버가 3초 뒤 다음 문제로 넘긴다. |
| `guess` | 숫자야구(`"427"`)와 단어 맞추기(`"ㅅㅜㅂㅏㄱ"`)에서 `text`로 추측한다. 0.7초 안에 다시 보내면 무시한다. 상대 맞추기에서는 내 차례에 지금 항목의 답을 보낸다. |
| `answers` | 상대 맞추기에서 내 정답 `answers`(`{ gender, class, mbti, name }`)를 입력하고 시작에 동의한다. |
| `throw` | 다트에서 내 차례에 던진다. `vx`, `vy`는 1초에 던지는 영역 너비의 몇 배를 쓸었는지이며 오른쪽과 위쪽이 양수다. |
| `roll` | 요트 다이스에서 주사위를 굴린다. `keep`은 남길 주사위를 참으로 표시한 5칸 배열이다. |
| `score` | 요트 다이스에서 `category`(0~11) 족보에 기록하고 차례를 넘긴다. |
| `submitMenus` | 공동 룰렛에서 고른 `items` 세 개를 낸다. |
| `editMenus` | 공동 룰렛에서 상대가 내기 전에 내가 낸 것을 다시 고른다. |
| `spin` | 둘 다 낸 뒤 공동 룰렛을 돌린다. |
| `resign` | 기권한다. 텔레파시 게임은 승패 없이 끝나고, 공동 룰렛은 돌리기 전에만 그만둘 수 있다. |

`game_state`의 자세한 형식은 [server/API.md](server/API.md#채팅방-미니게임)에 있다.

### 계정 API (REST)

POST 요청은 `Content-Type: application/json`으로 보낸다.

| Method | Endpoint | 설명 | 요청 | 성공 응답 | 인증 |
|---|---|---|---|---|---|
| POST | `/api/auth/signup` | 회원가입 | `{ username, password }` | 201 `{ username }` | 없음 |
| POST | `/api/auth/login` | 로그인. 세션 쿠키를 발급한다. | `{ username, password }` | 200 `{ username }` | 없음 |
| GET | `/api/auth/me` | 로그인 상태 확인 | 없음 | 200 `{ username, sessionId?, isAdmin? }` | 선택 |
| POST | `/api/auth/logout` | 로그아웃 | 없음 | 200 `{ username: null }` | 선택 |
| POST | `/api/auth/album` | 도감을 불러오거나 기록한다. | `{ owner, action, guest?, cat?, requestId? }` | 200 `{ entries }` | 회원 |
| POST | `/api/auth/album` | 업적 진행도를 저장하고 합계를 받는다. | `{ owner, action: "achievements", progress }` | 200 `{ clicks, wins, spins, secrets? }` | 회원 |
| GET | `/api/auth/word` | 혼자 하는 단어 맞추기의 단어 하나를 받는다. | 없음 | 200 `{ word }` | 없음 |
| GET | `/api/auth/daily` | 오늘의 단어의 내 기록과 랭킹을 본다. | 없음 | 200 `{ day, username, admin, play, total, average, ranking }` | 선택 |
| POST | `/api/auth/daily` | 오늘의 단어를 시작하거나 추측하거나 손님의 이름을 등록한다. | `{ action: "start" }`, `{ action: "guess", day, text }` 또는 `{ action: "register", day, name }` | 200, GET과 같은 형식 | 선택 |
| GET | `/api/auth/ranking?game=darts` | 다트, 요트 다이스(`yacht`), 숫자야구(`baseball`), 단어 맞추기(`word`)의 랭킹을 본다. | 없음 | 200 `{ username, admin, total, ranking }` | 선택 |
| POST | `/api/auth/ranking` | 혼자 한 게임의 점수나 걸린 시간을 랭킹에 올린다. | `{ game, scores, name? }` | 200, GET과 같은 형식 + `result` | 선택 |
| POST | `/api/auth/plays` | 혼자 하는 게임을 시작했다고 알린다. 통계에만 쓴다. | `{ game }` | 200 `{ ok: true }` | 없음 |
| GET | `/api/auth/board` | 게시판 글 목록을 20개씩 본다. | `?category=질문&before=글ID` (선택) | 200 `{ cat, posts, more }` | 선택 |
| GET | `/api/auth/board?id=글ID` | 글과 댓글을 본다. | 없음 | 200 글 + `comments` | 선택 |
| POST | `/api/auth/board` | 글을 쓴다. | `{ category, title, body, photo? }` | 201 `{ id }` | 선택 |
| POST | `/api/auth/board?id=글ID` | 댓글을 쓰거나, 이모지를 달거나, 글과 댓글을 고치고 지운다. | `{ body, replyTo? }`, `{ reaction, on, entry? }`, `{ action: "edit", … }` 또는 `{ action: "delete", commentId? }` | 댓글 201, 나머지 200 | 선택 |
| GET | `/api/auth/admin` | 관리자 페이지 | 없음 | 200 HTML | 관리자 |
| GET | `/api/auth/admin/dashboard` | 현황과 통계, 회원, 작업 기록, 오류 조회 | `?view=overview`, `members`, `security`, `health`, `errors` | 200 공통 현황 + `view`별 데이터 | 관리자 |
| GET | `/api/auth/admin/stats` | 접속 현황과 회원 목록 요약 | `?page=1&q=검색어` | 200 `{ online, waiting, rooms, total, count, page, pages, members }` | 관리자 |
| POST | `/api/auth/admin/revoke` | 일반 회원의 모든 로그인 해제. 매칭 대기 중이면 바로 취소한다. | `{ username }` | 200 `{ removed }` | 관리자 |
| POST | `/api/auth/admin/password` | 자기 비밀번호 변경. 모든 기기에서 로그아웃된다. | `{ current, next }` | 200 `{ removed }` | 관리자 |

- 아이디는 영문, 숫자, 밑줄(`_`) 4~20자이고 대소문자를 구분하지 않는다. 가입할 때 비밀번호는 8~20자다. 더 긴 비밀번호를 쓰는 기존 회원과 관리자를 위해 로그인은 128자까지 받는다.
- 로그인하지 않은 상태에서 `/api/auth/me`를 부르면 `username`이 `null`이다. `sessionId`는 로그인했을 때만, `isAdmin`은 관리자에게만 있다.
- `album`의 `owner`는 로그인한 아이디다. `action`이 `load`면 브라우저의 도감 `guest`를 계정에 합친 뒤 불러온다. `meet`은 만난 고양이를, `read`는 확인한 카드를 `cat` 번호로 기록한다. `meet`에 `requestId`를 함께 보내면 같은 요청이 다시 와도 한 번만 센다.
- 업적의 `progress`는 `{ source, clicks, wins, spins, secrets? }`다. 횟수는 브라우저가 센 누적값이며, 서버는 `source`마다 가장 큰 값을 저장한다.
- 게시판 글은 제목 60자, 내용 1,000자, 댓글은 200자까지다. 한 사람이 글이나 댓글 하나에 이모지를 5개까지 달 수 있다. 자세한 형식은 [server/API.md](server/API.md#몰캠-게시판)에 있다.
- 관리자 POST 요청에는 `X-Flow-Admin: 1` 헤더도 필요하다. 관리자가 바꾸는 새 비밀번호는 12~128자다.
- `dashboard`의 조회 기간, 필터, 정렬 값은 [server/API.md](server/API.md#관리자-페이지)에 있다.

**에러 상황:** 계정 API는 `{ "error": "안내 문구" }` 형식으로 응답한다.

| 상태 코드 | 상황 |
|---|---|
| 400 | 아이디, 비밀번호, 도감이나 업적 정보, 게시글 또는 조회 조건이 올바르지 않음 |
| 401 | 아이디나 비밀번호가 틀림, 또는 도감이나 관리자 기능을 로그인 없이 요청함 |
| 403 | 관리자가 아님, `X-Flow-Admin` 헤더가 없음, 로그인을 해제할 수 없는 대상임, 또는 다른 사람의 글이나 댓글을 고치려 함 |
| 404, 405, 415 | 없는 경로나 글, 잘못된 요청 방식, JSON이 아닌 요청 |
| 409 | 이미 사용 중인 아이디, `owner`가 로그인한 아이디와 다름, 또는 이모지를 5개 넘게 달려 함 |
| 429 | 같은 IP에서 1분에 30번 넘게 가입, 로그인, 관리자 비밀번호 변경을 시도함, 동시에 처리 중인 요청이 많음, 또는 짧은 시간에 글이나 플레이 기록을 너무 많이 보냄 |
| 503 | DB 오류 등으로 기능을 쓸 수 없음 |

### 운영 API (REST)

| Method | Endpoint | 설명 | 요청 | 성공 응답 |
|---|---|---|---|---|
| GET | `/healthz` | 서버와 DB 상태 확인. DB를 쓸 수 없으면 503을 반환한다. | 없음 | 200 `{ ok: true }` |
| POST | `/api/client-errors` | 브라우저 오류 기록. 서버 전체에서 1분에 120건까지 받는다. | `{ kind, retry, build, line, column, album? }` | 204 |

`/api/client-errors`는 실패해도 본문 없이 상태 코드만 반환한다. 자세한 형식은 [server/API.md](server/API.md#관리자-페이지)에 있다.

---

## 배포 결과물

- **서비스 URL:** (작성 예정)
- **GitHub 저장소:** https://github.com/madcamp-official/26w-w1-c3-03
- **시연 영상:** (선택)

### 기술 스택

| 분류 | 사용 기술 |
|---|---|
| Frontend | React, Vite, TypeScript, CSS |
| Backend | Node.js (JavaScript), Socket.IO |
| Database | Amazon DynamoDB (운영), SQLite `node:sqlite` (로컬 개발) |
| Deployment | AWS EC2, GitHub Actions |

Node 서버 하나가 빌드된 화면, 계정 API, Socket.IO를 같은 포트에서 제공한다. 대기열과 진행 중인 방은 서버 메모리에 있어서 서버를 재시작하면 사라진다.

운영 DB는 2027-01-01에 SQLite에서 DynamoDB로 옮겼고, 2027-01-02에 기능별 테이블로 나눴다. 설계는 [server/DYNAMODB.md](server/DYNAMODB.md), 전환 기록은 [server/ops](server/ops)에 있다.

### 폴더 구조

```
/
├─ client/                 화면
│  ├─ public/              고양이, 옷장 소품, 음식 그림
│  └─ src/
│     ├─ App.tsx           상태에 맞는 화면 표시
│     ├─ useChat.ts        소켓 이벤트를 화면 상태로 변환
│     ├─ useAlbum.ts       로그인 상태와 도감 저장
│     ├─ achievements.ts   업적과 칭호
│     ├─ closet.ts         냥이 옷장의 소품과 착용 상태
│     ├─ motion.ts         화면 전환 애니메이션
│     ├─ Cats.tsx          고양이 그림과 반응
│     └─ screens/          홈, 대기, 대화, 게임, 게시판, 도감, 업적, 옷장, 룰렛, 계정 화면
├─ server/                 실제 서버
│  ├─ handlers/            대기열, 채팅, 연결 해제 이벤트
│  ├─ services/            매칭, 방 관리, 배포 대기
│  ├─ db/                  SQLite 스키마, 저장, 관리자 권한 명령
│  ├─ db/dynamodb/         DynamoDB 저장과 데이터 이전 도구
│  ├─ ops/                 운영 DB 전환과 되돌리기 문서
│  ├─ test/                서버 테스트
│  ├─ games/board.mjs      틱택토와 오목
│  ├─ games/wheel.mjs      공동 룰렛
│  ├─ games/guess.mjs      숫자야구와 단어 맞추기의 공통 규칙
│  ├─ games/baseball.mjs   숫자야구
│  ├─ games/word.mjs       단어 맞추기 (words.mjs 단어 목록, jamo.mjs 자모 분해와 색 판정)
│  ├─ games/profile.mjs    상대 맞추기
│  ├─ games/darts.mjs      다트 (착지점과 점수 계산)
│  ├─ games/yacht.mjs      요트 다이스 (yachtRules.mjs 족보와 점수)
│  ├─ games/rules.json     화면과 함께 쓰는 칸 수와 입력 형식
│  ├─ game.mjs             게임 초대, 기권, 진행 관리
│  ├─ gameSession.mjs      초대와 게임의 제한 시간 관리
│  ├─ chatClock.mjs        게임 중에 멈추는 2분 채팅 시계
│  ├─ renju.mjs            오목 승리와 금수 판정
│  ├─ balance.mjs          텔레파시 게임
│  ├─ auth.mjs             회원가입과 로그인
│  ├─ daily.mjs            오늘의 단어와 랭킹
│  ├─ ranking.mjs          혼자 하는 게임 네 개의 랭킹
│  ├─ gamePlays.mjs        게임별 플레이 수 통계
│  ├─ community.mjs        몰캠 게시판
│  ├─ outfit.mjs           상대에게 보여 줄 소품 확인
│  ├─ album.mjs            계정별 도감 저장
│  ├─ achievements.mjs     계정별 업적 저장
│  ├─ admin.mjs            관리자 통계와 회원 관리
│  ├─ health.mjs           서버 상태와 오류 기록
│  ├─ clientErrors.mjs     브라우저 오류 수집
│  ├─ titles.json          칭호 이름
│  ├─ closet.json          옷장 소품과 얻는 조건
│  └─ catalog.json         채팅 시간, 고양이, 추천 인사와 주제, 빠른 반응, 게시판 이모지
├─ docs/                   게임 설계 문서
├─ mock-server/            혼자 개발할 때 쓰는 가짜 서버
└─ scripts/                한글 글꼴 용량 줄이기, 배포할 때 화면 파일 교체
```

### 실행 방법

Node.js 22.13 이상이 필요하다.

**혼자 화면 확인하기**

```bash
npm install
npm run dev
```

http://localhost:5173 을 연다. 가짜 상대가 1초 뒤 매칭되어 메시지와 빠른 반응에 답하고, 게임 초대도 수락한다. `/leave`를 보내면 상대가 나간 상황을 볼 수 있다.

**실제 서버로 두 명이 대화하기**

```bash
npm install
npm run build
npm start
```

일반 창과 시크릿 창에서 각각 http://localhost:3000 을 연다. 같은 브라우저의 일반 탭끼리는 매칭되지 않는다.

| 명령 | 설명 |
|---|---|
| `npm run dev` | 화면과 가짜 서버를 함께 실행 |
| `npm run dev:client` | 화면만 실행. 3000번 포트의 서버에 연결한다. |
| `npm run dev:mock` | 가짜 서버만 실행 |
| `npm run build` | 타입 검사 후 `client/dist`에 빌드 |
| `npm start` | 실제 서버 실행 |
| `node --test server/test/*.test.mjs` | 서버 테스트 실행 |
| `node server/db/admin.mjs grant 아이디` | 가입한 회원에게 관리자 권한 부여. `revoke`로 회수한다. 권한이 바뀌면 다시 로그인해야 한다. |

**환경 변수**

| 이름 | 기본값 | 설명 |
|---|---|---|
| `PORT` | `3000` | 서버 포트 |
| `DB_DRIVER` | `sqlite` | 저장소. `sqlite`, `dynamodb`, `dynamodb-split` 중 하나다. |
| `DB_PATH` | `server/data/campfire.sqlite` | SQLite 파일 경로 |
| `AWS_REGION` | 없음 | DynamoDB 리전. `dynamodb`에서는 꼭 `ap-southeast-2`로 적고, `dynamodb-split`에서는 없으면 `ap-southeast-2`를 쓴다. |
| `DYNAMODB_SPLIT_ENV` | `dev` | `dynamodb-split`에서 쓸 테이블. `dev` 또는 `prod` |
| `DYNAMODB_TABLE_NAME` | 없음 | `dynamodb`에서 쓸 테이블 이름 |
| `TRUSTED_PROXY_IPS` | `127.0.0.1,::1` | `X-Forwarded-For`를 믿을 프록시 IP. 쉼표로 구분한다. |

`.env` 파일은 자동으로 읽지 않는다. 파일로 관리하려면 [server/.env.example](server/.env.example)을 `server/.env`로 복사하고 `node --env-file=server/.env server/index.mjs`로 실행한다.

가짜 서버는 대화를 저장하지 않지만, 계정, 게시판, 랭킹 등은 로컬의 SQLite 파일에 저장한다.

### 자동 배포

`main`에 푸시하면 [GitHub Actions](.github/workflows/deploy.yml)가 빌드와 서버 테스트를 실행하고, 통과한 코드를 EC2에 배포한다.

- 화면만 바뀌었으면 서버를 재시작하지 않는다.
- 서버나 패키지가 바뀌었으면 새 매칭을 잠시 멈추고, 진행 중인 대화가 끝나기를 최대 150초 기다린 뒤 재시작한다.
- 열려 있던 화면이 깨지지 않도록 이전 화면 파일을 최소 48시간 남겨 둔다.
- 배포한 뒤 `/healthz`와 새 화면이 정상으로 응답하는지 확인한다.

필요한 Secrets와 Variables는 워크플로 파일 위쪽 주석에 정리되어 있다.

---

## 회고 문서

> [KPT 방법론 참고](https://velog.io/@habwa/%EB%8B%A8%EA%B8%B0-%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8-%ED%9A%8C%EA%B3%A0-KPT-%EB%B0%A9%EB%B2%95%EB%A1%A0)

### Keep — 잘 된 점, 다음에도 유지할 것

-
-
-

### Problem — 아쉬웠던 점, 개선이 필요한 것

-
-
-

### Try — 다음번에 시도해볼 것

-
-
-

### 팀원별 소감

**팀원 1:**

> 

**팀원 2:**

> 

**팀원 3:**

> 

---

## 참고 자료

- [SDD(스펙 주도 개발) 이해하기](https://news.hada.io/topic?id=21338)
- [Software Design Document Best Practices](https://www.atlassian.com/work-management/project-management/design-document)
- [IA 정보구조도 작성 방법](https://brunch.co.kr/@nyonyo/7)
- [기획자 화면설계서 작성법](https://brunch.co.kr/@soup/10)
- [Figma 와이어프레임 가이드](https://www.figma.com/ko-kr/resource-library/what-is-wireframing/)
- [무료 Figma 와이어프레임 키트](https://www.figma.com/ko-kr/templates/wireframe-kits/)
- [와이어프레임 실전](https://www.elancer.co.kr/blog/view?seq=164)
- [ERD/DB 설계 총정리](https://inpa.tistory.com/entry/DB-%F0%9F%93%9A-%EB%8D%B0%EC%9D%B4%ED%84%B0-%EB%AA%A8%EB%8D%B8%EB%A7%81-%EA%B0%9C%EB%85%90-ERD-%EB%8B%A4%EC%9D%B4%EC%96%B4%EA%B7%B8%EB%9E%A8)
- [API 명세서 작성 가이드라인](https://velog.io/@sebinChu/BackEnd-API-%EB%AA%85%EC%84%B8%EC%84%9C-%EC%9E%91%EC%84%B1-%EA%B0%80%EC%9D%B4%EB%93%9C-%EB%9D%BC%EC%9D%B8)
- [좋은 README 작성하는 방법](https://velog.io/@sabo/good-readme)
- [단기 프로젝트 회고 KPT 방법론](https://velog.io/@habwa/%EB%8B%A8%EA%B8%B0-%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8-%ED%9A%8C%EA%B3%A0-KPT-%EB%B0%A9%EB%B2%95%EB%A1%A0)
