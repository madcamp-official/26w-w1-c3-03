# Campfire

로그인 없이 두 사람이 무작위로 만나 1:1로 대화하는 모바일 웹

## 공통과제 I : 웹 기반 프로젝트 (2~3인 1팀)

**목적:** 공통 과제를 함께 수행하며 웹 개발의 전체 흐름을 빠르게 익히고 협업에 적응하기

**결과물:** 기획부터 배포까지 완료된 웹 서비스와 관련 문서 일체

> **초안:** MVP 개발 중에 작성한 문서입니다.
> - **(임시)**: 아직 확정하지 않아 바뀔 수 있는 내용
> - **MVP 이후**: MVP를 완성한 뒤 추가할 내용
>
> 현재 어디까지 구현됐는지는 [주요 구현 내용](#주요-구현-내용)에서 확인할 수 있습니다.

---

## 팀원

| 이름 | 학교 | GitHub | 역할 |
|---|---|---|---|
| (작성 예정) | (작성 예정) | (작성 예정) | A |
| (작성 예정) | (작성 예정) | (작성 예정) | B |
| (작성 예정) | (작성 예정) | (작성 예정) | C |

---

## 기획안

- **주제:** 로그인 없이 바로 시작하는 1:1 랜덤 채팅 모바일 웹
- **목적 (임시):** 가입이나 프로필 작성 없이, 버튼 한 번으로 처음 만난 사람과 부담 없이 대화할 수 있게 한다.
- **핵심 기능:**
  - 대기 중인 두 사람을 무작위로 연결하는 랜덤 매칭
  - 임시 별명으로 주고받는 1:1 실시간 채팅
  - 대화를 DB에 저장하고, 지난 대화를 다시 읽을 수 있는 대화 기록 (저장은 MVP, 화면은 MVP 이후)
- **예상 사용자 (임시):** 개인 정보를 드러내지 않고 새로운 사람과 가볍게 대화하고 싶은 사람
- **팀원별 역할 (임시):**

| 역할 | 담당 |
|---|---|
| A | 서버: 대기열, 매칭, 방 관리, 메시지 전달, 대화 저장 |
| B | 화면: 홈, 대기, 대화, 지난 대화 |
| C | 연결: 소켓 이벤트와 화면 상태 관리, 개발 환경, 빌드 |

### 개발 일정

| 단계 | 목표 |
|---|---|
| MVP (2027-01-01까지) | 랜덤 매칭, 1:1 채팅, 퇴장 안내, 대화 DB 저장, 배포 |
| MVP 이후 | 사용자가 지난 대화를 볼 수 있는 화면 |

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

| 기능 | 설명 | 우선순위 | 단계 |
|---|---|---|---|
| 대화 시작 | 로그인 없이 버튼을 눌러 상대를 찾기 시작한다. | 필수 | MVP |
| 대기 취소 | 상대를 찾는 중에 취소하고 홈으로 돌아간다. | 필수 | MVP |
| 랜덤 매칭 | 기다리는 다른 사람과 무작위로 연결된다. 자기 자신과는 연결되지 않는다. | 필수 | MVP |
| 임시 별명 | 매칭될 때마다 별명을 받는다. 한 방의 두 사람은 별명이 서로 다르다. | 필수 | MVP |
| 메시지 주고받기 | 메시지를 실시간으로 주고받는다. 한 번에 500자까지 보낼 수 있고 빈 메시지는 보낼 수 없다. | 필수 | MVP |
| 나가기 | 확인창 없이 바로 대화를 끝내고 홈으로 돌아간다. | 필수 | MVP |
| 상대 퇴장 안내 | 상대가 나가거나 연결이 끊기면 안내를 본다. 대화 내용은 화면에 남고 입력창은 막힌다. | 필수 | MVP |
| 새 상대 찾기 | 상대가 나간 뒤 바로 새로운 상대를 찾는다. | 필수 | MVP |
| 연결 문제 안내 | 서버에 연결하지 못하거나 연결이 끊기면 안내를 보고 다시 시작할 수 있다. | 필수 | MVP |
| 대화 저장 | 주고받은 대화가 서버의 DB에 저장된다. MVP에서는 사용자 화면에 보이지 않는다. | 필수 | MVP |
| 저장 안내 (임시) | 대화를 시작하기 전에 대화가 저장된다는 안내를 본다. | 필수 | MVP |
| 지난 대화 보기 | 끝난 대화의 목록과 내용을 다시 읽는다. 대화를 이어서 할 수는 없다. | 선택 (임시) | MVP 이후 |

로그인, 프로필, 게시글, 신고, 끊긴 대화 이어하기는 만들지 않는다.

---

## IA 및 화면 설계서

### 서비스 구조 (IA)

페이지를 이동하지 않고, 한 페이지 안에서 상태에 따라 화면이 바뀐다. 점선은 MVP 이후에 추가할 흐름이다.

```mermaid
flowchart TD
    home["홈"]
    waiting["대기"]
    chatting["대화"]
    ended["대화 (상대 퇴장)"]
    history["지난 대화 (MVP 이후)"]

    home -->|대화 시작| waiting
    waiting -->|취소| home
    waiting -->|매칭됨| chatting
    chatting -->|나가기| home
    chatting -->|상대가 나감| ended
    ended -->|새 상대 찾기| waiting
    ended -->|홈으로| home
    home -.->|지난 대화| history
    history -.->|홈으로| home
```

연결이 끊기면 어느 화면에서든 홈으로 돌아가 안내 문구를 보여준다.

### 페이지별 화면 설계

휴대폰 세로 화면을 기준으로 한다. 와이어프레임은 디자인이 정해지면 추가할 예정이다.

| 페이지 | 주요 UI 요소 | 사용자 행동 | 비고 |
|---|---|---|---|
| 홈 | 서비스 이름, "대화 시작" 버튼, 대화 저장 안내 (임시), 연결 문제 안내 문구 | "대화 시작"을 눌러 상대를 찾는다. | 연결 중에는 버튼이 비활성화된다. |
| 대기 | 상대를 찾고 있다는 문구, "취소" 버튼 | 기다리거나 취소한다. | 대기 시간제한은 없다. |
| 대화 | 상대 별명, 내 별명, 메시지 목록, 메시지 입력창, "보내기", "나가기" 버튼 | 메시지를 읽고 보낸다. 원할 때 나간다. |  |
| 대화 (상대 퇴장) | 이전 메시지 목록, 퇴장 안내, "새 상대 찾기", "홈으로" 버튼 | 새 상대를 찾거나 홈으로 간다. | 대화와 같은 화면이며 입력창이 막힌다. |
| 지난 대화 (임시) | 대화 목록 테이블(상대 별명, 시작 시각, 메시지 수), 선택한 대화의 메시지 | 대화를 골라 내용을 읽는다. | MVP 이후. 읽기만 가능하다. |

<!-- TODO(B): 와이어프레임 이미지 또는 Figma 링크 -->

---

## DB 스키마 (임시)

MVP부터 대화를 DB에 저장한다. 저장한 대화를 사용자가 보는 화면은 MVP 이후에 추가한다.

| 항목 | 임시로 정한 내용 |
|---|---|
| DB | SQLite. 바뀌면 아래 필드 타입도 맞춰 수정한다. |
| 브라우저 ID | 해시로 바꿔 저장한다. 원래 값은 저장하지 않는다. |
| 별명과 대화 내용 | 그대로 저장한다. 별명은 매칭마다 서버가 만드는 임시 이름이다. |
| 보관 기간 | 미정 |

```mermaid
erDiagram
    rooms ||--|{ participants : "참여"
    rooms ||--o{ messages : "포함"
    participants ||--o{ messages : "작성"

    rooms {
        bigint id PK
        datetime started_at
        datetime ended_at
    }
    participants {
        bigint id PK
        bigint room_id FK
        varchar client_id_hash
        varchar nickname
    }
    messages {
        bigint id PK
        bigint room_id FK
        bigint participant_id FK
        varchar text
        datetime sent_at
    }
```

### 테이블 목록

| 테이블명 | 설명 |
|---|---|
| `rooms` | 매칭으로 만들어진 대화방 |
| `participants` | 대화방에 참여한 사람. 방마다 두 명이다. |
| `messages` | 대화방에서 주고받은 메시지 |

### 주요 테이블 스키마

**rooms**

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | BIGINT | PK | 대화방 번호 |
| `started_at` | DATETIME | NOT NULL | 매칭된 시각 |
| `ended_at` | DATETIME | NULL 가능 | 대화가 끝난 시각. 대화 중이면 비어 있다. |

**participants**

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | BIGINT | PK | 참여자 번호 |
| `room_id` | BIGINT | FK → `rooms.id`, NOT NULL | 참여한 대화방 |
| `client_id_hash` | VARCHAR(64) | NOT NULL | 브라우저를 구분하는 임의 ID의 SHA-256 해시 |
| `nickname` | VARCHAR(30) | NOT NULL | 이 방에서 쓴 별명 |

**messages**

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | BIGINT | PK | 메시지 번호 |
| `room_id` | BIGINT | FK → `rooms.id`, NOT NULL | 메시지가 속한 대화방 |
| `participant_id` | BIGINT | FK → `participants.id`, NOT NULL | 보낸 사람 |
| `text` | VARCHAR(500) | NOT NULL | 메시지 내용 |
| `sent_at` | DATETIME | NOT NULL | 보낸 시각 |

로그인이 없으므로 누구의 대화인지 구분할 값이 필요하다. 브라우저마다 임의의 ID를 만들어 브라우저에 보관하고, DB에는 그 해시만 저장한다. MVP부터 함께 저장해야 나중에 지난 대화를 보여줄 수 있다. 브라우저 데이터를 지우거나 다른 기기를 쓰면 지난 대화를 볼 수 없다.

---

## API 문서

### 실시간 이벤트 (Socket.IO, MVP)

매칭과 채팅은 서버가 먼저 알려야 하므로 REST API 대신 Socket.IO 이벤트를 쓴다.

| 방향 | 이벤트 | 데이터 | 설명 |
|---|---|---|---|
| 클라이언트 → 서버 | `join_queue` | `{ cat }` (선택) | 대기 중인 고양이 번호(0~11)를 알려준다. 같은 브라우저 ID끼리는 매칭하지 않는다. |
| 클라이언트 → 서버 | `leave_queue` | 없음 | 대기를 취소한다. |
| 클라이언트 → 서버 | `send_message` | `{ text }` | 메시지를 보낸다. |
| 클라이언트 → 서버 | `leave_room` | 없음 | 대화방에서 나간다. |
| 서버 → 클라이언트 | `waiting` | 없음 | 대기열에 등록됐다. |
| 서버 → 클라이언트 | `matched` | `{ myNickname, partnerNickname, startedAt }` | 방 생성 시각(ms)부터 2분을 센다. |
| 클라이언트 → 서버 | `change_topic` | `{ action, revision }` | 현재 버전(초깃값 0)으로 교체(swap) 또는 다음 질문(next)을 요청한다. |
| 서버 → 클라이언트 | `topic_changed` | `{ revision, round, choice, start }` | 두 사람에게 같은 질문과 시작 메시지 번호를 전달한다. 인덱스는 0부터 시작한다. |
| 양방향 | `typing` | boolean | 입력 여부만 상대에게 전달한다. 초안은 전송하지 않는다. |
| 서버 → 클라이언트 | `new_message` | `{ sender: "me" \| "partner", text, sentAt }` | 새 메시지. 보낸 사람에게도 전달한다. |
| 서버 → 클라이언트 | `room_expired` | 종료 시각(ms) | 대국 시간을 제외한 120초가 지나면 양쪽 대화를 종료하고 재매칭을 허용한다. |
| 서버 → 클라이언트 | `partner_left` | 없음 | 상대가 나갔다. |

`sentAt`은 밀리초 단위 숫자다.

브라우저 ID는 이벤트에 넣지 않고 소켓을 연결할 때 함께 전달한다. (임시)

**에러 상황**

| 상황 | 처리 |
|---|---|
| 서버에 연결할 수 없음 | 홈에서 안내 문구를 보여주고 다시 시도할 수 있게 한다. |
| 사용 중 연결이 끊김 | 퇴장으로 처리한다. 본인은 안내와 함께 홈으로 돌아가고, 상대는 `partner_left`를 받는다. |
| 빈 메시지 또는 500자 초과 | 앞뒤 공백을 제거한 뒤 빈 메시지는 막고, 500자로 제한한다. 클라이언트와 서버에서 모두 확인한다. |
| 대기열에 여러 번 들어가려 함 | 한 연결은 한 번만 등록된다. |
| DB 저장에 실패함 (임시) | 채팅은 계속하고, 서버 로그에 오류만 남긴다. 메시지 내용은 로그에 남기지 않는다. |
| 취소와 매칭이 겹침 | 화면은 그대로 두고 `leave_room`을 보내 방에서 나간다. |

### 지난 대화 API (REST, MVP 이후, 임시)

| Method | Endpoint | 설명 | 요청 | 응답 | 인증 |
|---|---|---|---|---|---|
| GET | `/api/rooms` | 내 지난 대화 목록 | 없음 | `{ rooms: [{ id, myNickname, partnerNickname, startedAt, endedAt, messageCount }] }` | `X-Client-Id` 헤더 |
| GET | `/api/rooms/:id/messages` | 지난 대화의 메시지 | 경로의 `id` | `{ messages: [{ sender, text, sentAt }] }` | `X-Client-Id` 헤더 |

**에러 상황**

| 상태 코드 | 상황 |
|---|---|
| 401 | `X-Client-Id`가 없거나 형식이 잘못됨 |
| 404 | 대화방이 없거나 내가 참여한 대화방이 아님 |
| 500 | 서버 또는 DB 오류 |

---

## 배포 결과물

- **서비스 URL:** (배포 후 작성 예정)
- **GitHub 저장소:** https://github.com/madcamp-official/26w-w1-c3-03
- **시연 영상:** (선택)

### 실행 방법

Node.js 22.13 이상이 필요하다.

```bash
# 의존성 설치
npm install

# 화면과 가짜 서버를 함께 실행
npm run dev
```

브라우저에서 http://localhost:5173 을 연다. 가짜 서버는 혼자서도 화면을 확인할 수 있는 개발용 서버로, 1초 뒤 매칭되고 보낸 메시지에 자동으로 답한다. `/leave`를 보내면 상대가 나간 상황을 볼 수 있다.

| 명령 | 설명 |
|---|---|
| `npm run dev` | 화면과 가짜 서버를 함께 실행 |
| `npm run dev:client` | 화면만 실행. 3000번 포트에서 실행 중인 서버에 연결 |
| `npm run dev:mock` | 가짜 서버만 실행 |
| `npm run build` | 타입 검사 후 `client/dist`에 빌드 |
| `npm start` | 실제 서버 실행. 빌드된 화면도 함께 제공하므로 먼저 `npm run build`를 실행한다. |

### 주요 구현 내용

#### 1:1 미니게임

채팅 입력창 옆 **게임**에서 틱택토 또는 오목을 선택하면 상대에게 초대가 도착한다. 상대가 **열기 → 같이 하기**를 누르면 초대한 사람이 X 또는 흑돌로 먼저 둔다. 빈칸이나 교차점을 고른 뒤 하단 버튼으로 확정한다. 틱택토는 세 칸, 오목은 금수 없이 다섯 돌 이상을 연속으로 이으면 이긴다.

게임판 아래에서 계속 채팅할 수 있다. 상단 **채팅방**을 누르면 게임판만 접히고, 채팅방 상단에서 다시 열 수 있다. 초대를 수락하면 두 사람의 2분 채팅 타이머가 멈춘다. 게임판을 접어도 멈춘 상태가 유지되고 승패·무승부·기권이 확정되면 남은 시간부터 다시 흐른다. 초대 대기 시간은 차감된다.

두 사람으로 확인하려면 `npm run build` 후 `npm start`를 실행하고 서로 다른 브라우저나 일반 창과 시크릿 창에서 `http://localhost:3000`에 접속한다. 같은 브라우저 프로필의 일반 탭끼리는 매칭되지 않는다. `npm run dev`에서는 가짜 상대가 초대를 수락하고 자동으로 수를 둔다.

- [x] 홈, 대기, 대화의 화면 전환과 상태 관리
- [x] 연결 실패와 연결 끊김 안내
- [x] 혼자 개발할 수 있는 가짜 서버
- [ ] 두 사용자를 연결하는 실제 서버
- [ ] 대화 DB 저장
- [ ] 화면 디자인과 저장 안내
- [ ] 배포
- [ ] 지난 대화 화면 (MVP 이후)

### 기술 스택

| 분류 | 사용 기술 |
|---|---|
| Frontend | React, Vite, TypeScript |
| Backend | Node.js, Socket.IO (서버 언어는 TypeScript와 JavaScript 중 결정 예정) |
| Database | SQLite (임시) |
| Deployment | KCLOUD VM (임시) |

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
