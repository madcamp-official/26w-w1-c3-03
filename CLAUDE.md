# Campfire

로그인 없이 두 사람이 무작위로 만나 1:1로 채팅하는 모바일 웹. 대화는 서버의 DB에 저장하지만, MVP에서는 사용자가 지난 대화를 볼 수 없다.

- 몰입캠프 1주차, 3명이 함께 개발
- **2027-01-01까지 MVP 완성: 랜덤 매칭 → 채팅 → 대화 DB 저장까지만**

## MVP 범위

**만든다:** 홈, 대기, 채팅, 상대 퇴장 안내, 새 상대 찾기, 대화 DB 저장, 저장 안내 문구, 배포

**MVP 이후에 만든다:** 지난 대화 화면 (읽기만 가능). MVP에서는 화면도 조회 API도 만들지 않는다.

**만들지 않는다:** 로그인, 프로필, 게시글, 질문 카드, 모닥불, 신고, 재접속 복구.
요청받지 않은 기능은 추가하지 않는다.

## 기술

| 항목 | 선택 |
|---|---|
| 프론트 | React + Vite + TypeScript |
| 서버 | Node.js (언어는 TypeScript와 JavaScript 중 A가 결정) |
| 통신 | Socket.IO |
| DB | SQLite (임시. A가 확정) |
| 스타일 | 미정. B가 정하기 전에는 일반 CSS |
| 배포 | Node 서버 하나가 빌드된 화면과 소켓을 함께 제공 (KCLOUD VM, 임시) |

라우터와 상태 관리 라이브러리는 쓰지 않는다.

## 폴더와 담당

```
/
├─ CLAUDE.md
├─ package.json              C  개발, 빌드, 실행 명령
├─ client/
│  ├─ vite.config.ts         C  /socket.io 프록시
│  └─ src/
│     ├─ App.tsx             C  상태에 맞는 화면 표시
│     ├─ useChat.ts          C  소켓 이벤트를 화면 상태로 변환
│     ├─ socket.ts           C  소켓 연결 설정
│     ├─ types.ts            B, C  공통 타입
│     └─ screens/
│        ├─ StartScreen.tsx    B
│        ├─ WaitingScreen.tsx  B
│        └─ ChatScreen.tsx     B
├─ server/                   A  대기열, 매칭, 방 관리, 메시지 전달, 대화 저장
└─ mock-server/              C  A의 서버가 완성되기 전에 쓰는 가짜 서버
```

다른 사람이 담당하는 파일은 수정하기 전에 먼저 물어본다.

## 화면 상태

`status`는 `"home" | "waiting" | "chatting" | "ended"` 중 하나다.

| 현재 | 계기 | 다음 | 보낼 이벤트 |
|---|---|---|---|
| home | "대화 시작" 클릭 | `waiting` 수신 후 waiting | `join_queue` |
| waiting | 취소 | home | `leave_queue` |
| waiting | `matched` 수신 | chatting | 없음 |
| chatting | 나가기 | home | `leave_room` |
| chatting | `partner_left` 수신 | ended | 없음 |
| ended | 새 상대 찾기 | `waiting` 수신 후 waiting | `join_queue` |
| ended | 홈으로 | home | 없음 |
| 모든 상태 | 연결 끊김 | home + 안내 문구 | 없음 |

## 이벤트 명세

이름이나 형식을 바꾸려면 세 명이 먼저 합의한다.

| 방향 | 이벤트 | 데이터 |
|---|---|---|
| 클라이언트 → 서버 | `join_queue` | 없음 |
| 클라이언트 → 서버 | `leave_queue` | 없음 |
| 클라이언트 → 서버 | `send_message` | `{ text }` |
| 클라이언트 → 서버 | `leave_room` | 없음 |
| 서버 → 클라이언트 | `waiting` | 없음 (대기열 등록 확인) |
| 서버 → 클라이언트 | `matched` | `{ myNickname, partnerNickname }` |
| 서버 → 클라이언트 | `new_message` | `{ sender: "me" \| "partner", text, sentAt }` |
| 서버 → 클라이언트 | `partner_left` | 없음 |

- `sentAt`은 밀리초 단위 숫자다 (`Date.now()`).
- `new_message`는 보낸 사람에게도 전달한다.
- 방 번호는 주고받지 않는다. 서버가 연결을 기준으로 방을 찾는다.
- 브라우저 ID는 이벤트에 넣지 않고 연결할 때 `auth: { clientId }`로 전달한다. 서버는 `socket.handshake.auth.clientId`로 읽는다. (임시)

## 동작 규칙

**매칭**
- 한 연결은 대기열에 한 번만 들어간다. 자기 자신과 매칭되지 않는다.
- 대기 시간제한은 없다. 직전 상대를 다시 만날 수 있다.
- 별명은 매칭될 때 서버가 만든다 (예: 졸린 수달). 한 방의 두 사람은 별명이 서로 다르다.
- 취소와 매칭이 겹쳐 waiting이 아닐 때 `matched`를 받으면, 화면은 바꾸지 않고 `leave_room`을 보낸다.

**메시지**
- 클라이언트는 `new_message`를 받았을 때만 목록에 추가한다. 보낼 때 추가하면 두 번 보인다.
- 앞뒤 공백을 제거하고, 빈 메시지는 막고, 최대 500자로 제한한다. 클라이언트와 서버 양쪽에서 확인한다.
- 새로 매칭되면 이전 메시지를 모두 비운다.
- 서버 로그에 메시지 내용을 남기지 않는다.

**대화 저장** (임시. 테이블 구조는 README의 DB 스키마 참고)
- 매칭과 채팅을 먼저 완성한 뒤 추가한다.
- 메시지를 전달할 때마다 저장한다. 저장에 실패해도 채팅은 계속한다.
- 브라우저 ID는 클라이언트가 임의로 만들어 브라우저에 보관한다. DB에는 SHA-256 해시만 저장하고 원래 값은 저장하지 않는다.
- 별명과 메시지 내용은 그대로 저장한다.
- 홈에서 대화를 시작하기 전에 대화가 저장된다는 안내를 보여준다.
- DB 파일은 Git에 올리지 않는다.
- 보관 기간은 미정이다.

**퇴장과 연결**
- 나가기는 확인창 없이 바로 처리한다.
- 상대가 나가면 대화는 화면에 남기고 입력창만 막는다.
- 새로고침, 창 닫기, 연결 끊김은 모두 퇴장으로 처리한다.
- 그래서 Socket.IO 자동 재연결은 끈다 (`reconnection: false`).

## ChatScreen 약속 (B와 C)

`ChatScreen`은 소켓을 직접 쓰지 않고 아래 값만 받는다.

```ts
type Message = {
  sender: "me" | "partner";
  text: string;
  sentAt: number;
};

type ChatScreenProps = {
  messages: Message[];
  myNickname: string;
  partnerNickname: string;
  partnerLeft: boolean;           // status === "ended"
  onSend: (text: string) => void;
  onLeave: () => void;
  onRematch: () => void;
  onHome: () => void;
};
```

## 구현할 때 주의할 점

- `socket.ts`는 `autoConnect: false`로 두고 "대화 시작"을 눌렀을 때 연결한다.
- 연결 중에는 버튼을 비활성화한다. 실패하면 안내 문구를 띄우고 다시 누를 수 있게 한다.
- `useEffect`에서 `socket.on`으로 등록한 이벤트는 정리 함수에서 `socket.off`로 해제한다.
- 개발 중에는 Vite 프록시로 `/socket.io`를 `http://localhost:3000`에 넘긴다 (`ws: true`).
- 서버 포트는 `process.env.PORT`를 쓰고, 없으면 3000을 쓴다.
- 휴대폰 세로 화면을 기준으로 만든다.

## 완료 기준

- [ ] 배포 주소에서 휴대폰 2대가 로그인 없이 매칭된다
- [ ] 메시지가 양쪽에 한 번씩, 같은 순서로 보인다
- [ ] 대기를 취소한 사람은 매칭되지 않는다
- [ ] "대화 시작"을 연속으로 눌러도 자기 자신과 매칭되지 않는다
- [ ] 한쪽이 나가거나 창을 닫으면 상대에게 안내가 뜬다
- [ ] 새로 매칭된 방에 이전 메시지가 보이지 않는다
- [ ] 3명이 동시에 접속하면 2명만 매칭되고 1명은 계속 대기한다
- [ ] 주고받은 메시지가 DB에 한 번씩 저장되고, 브라우저 ID는 해시로만 남는다
- [ ] DB 저장에 실패해도 채팅이 계속된다
- [ ] 홈에 대화가 저장된다는 안내가 보인다
