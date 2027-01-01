# Campfire Socket.IO API

프론트엔드 B·C와 백엔드 A가 공유할 실시간 API 명세이다. 기존 이벤트 이름과 데이터 형식을 유지한다. 새 회원가입·로그인 HTTP API는 [AUTH.md](./AUTH.md)에 있다.

이 문서의 매칭·메시지·퇴장 기능은 실제 서버에 구현되어 있다. 테스트는 프로젝트 루트에서 `node --test server/test/*.test.mjs`로 실행한다.

## 연결 정보

| 항목 | 값 |
|---|---|
| 개발 서버 | `http://localhost:3000` |
| 프로토콜 | Socket.IO 4.x |
| namespace | `/` (기본값) |
| path | `/socket.io` (기본값) |
| 클라이언트 | `socket.io-client` |
| 연결 시작 | 사용자가 대화 시작을 눌렀을 때 `socket.connect()` |
| 클라이언트 설정 | `autoConnect: false`, `reconnection: false` |
| 인증 | 기존 익명 연결 허용. 로그인한 연결은 HttpOnly 세션 쿠키로 회원 식별 |

프론트는 개발 중 Vite 프록시를 통해 연결하고 빌드 후에는 같은 서버의 Socket.IO에 연결한다. 아래 이벤트는 HTTP URL이 아니라 Socket.IO 이벤트이다. 채팅용 REST 엔드포인트는 제공하지 않는다. `GET /`는 client/dist의 index.html을 반환하고, 빌드가 없으면 실행 확인용 텍스트 `Campfire server`를 반환한다.

회원 기능에는 POST /api/auth/signup, POST /api/auth/login, GET /api/auth/me, POST /api/auth/logout을 추가했다. 로그인 후 소켓을 연결하면 쿠키 세션에서 회원 ID를 읽고 participants.user_id에 저장한다. 기존 matched와 new_message에는 회원 정보를 추가하지 않는다. 회원 화면과 /api 개발 프록시는 프론트 담당자의 연동이 필요하다.

방 ID, 사용자 ID, 상대 ID는 요청에 넣지 않는다. 서버가 현재 연결을 기준으로 방과 상대를 찾는다. `socket.id`는 현재 연결의 식별자이며 재접속하면 새 연결로 취급한다.

### 브라우저 ID 전달

브라우저는 `crypto.randomUUID()`로 UUID v4를 한 번 생성해 localStorage에 보관하고, 연결할 때 `auth: { clientId }`로 전달한다. 이 값은 개별 업무 이벤트에 넣지 않는다. 서버는 UUID를 소문자로 정규화한 SHA-256 해시만 DB에 저장한다.

main에서 반영한 client/src/clientId.ts와 socket.ts가 UUID 보관 및 auth 전달을 담당한다. 아래는 해당 계약을 설명하는 간단한 예시이다. 실제 코드는 localStorage를 쓸 수 없을 때 페이지 내 임시 ID도 지원한다.

```js
const key = "campfire.clientId";
let clientId = localStorage.getItem(key);
if (!clientId) {
  clientId = crypto.randomUUID();
  localStorage.setItem(key, clientId);
}
const socket = io({
  autoConnect: false,
  reconnection: false,
  auth: { clientId },
});
```

명시한 clientId가 UUID v4 형식이 아니면 `connect_error`의 message가 `INVALID_CLIENT_ID`가 된다. 기존 프론트와의 호환을 위해 clientId 생략 시 연결마다 임시 ID를 생성해 해시로 저장한다. 이 임시 ID는 브라우저에 전달·보관되지 않으므로 다음 연결의 기록과 연관 지을 수 없다. 브라우저 데이터가 삭제되면 기존 기록의 식별 정보도 잃는다.

## 이벤트 요약

| 방향 | 이벤트 | 데이터 | 목적 |
|---|---|---|---|
| 클라이언트 → 서버 | `join_queue` | 없음 | 매칭 대기 등록 |
| 클라이언트 → 서버 | `leave_queue` | 없음 | 대기 취소 |
| 클라이언트 → 서버 | `send_message` | `{ text: string }` | 현재 방에 메시지 전송 |
| 클라이언트 → 서버 | `leave_room` | 없음 | 현재 방 종료 |
| 클라이언트 → 서버 | `get_room_time` | 응답 콜백만 전달 | 현재 방의 만료 시각 조회 |
| 서버 → 클라이언트 | `waiting` | 없음 | 대기 등록 완료 |
| 서버 → 클라이언트 | `matched` | `{ myNickname: string, partnerNickname: string }` | 매칭 완료 |
| 서버 → 클라이언트 | `room_time` | `{ startedAt, expiresAt, serverNow, remainingMs }` | 매칭 직후와 이후 5초마다 현재 방 시간 전송 |
| 서버 → 클라이언트 | `new_message` | `{ sender: "me" 또는 "partner", text: string, sentAt: number }` | 메시지 수신 |
| 서버 → 클라이언트 | `partner_left` | 없음 | 상대 퇴장 또는 연결 해제 |
| 서버 → 클라이언트 | `room_expired` | 없음 | 설정된 유지 시간 만료로 방 종료, 양쪽에 전송 |

기존 join_queue / leave_queue / send_message / leave_room 요청에는 acknowledgement 콜백이나 HTTP 상태 코드가 없다. 잘못된 상태·입력의 요청은 무시한다. 새 get_room_time만 응답 콜백(acknowledgement)을 사용한다. `connect`, `connect_error`, `disconnect`는 Socket.IO가 제공하는 연결 이벤트이다.

## 서버 상태와 프론트 상태

| 시점 | 서버 상태 | 프론트 상태 |
|---|---|---|
| 연결 직후 | `idle` | `home` 또는 연결 진행 중 |
| 대기 등록 완료 | `waiting` | `waiting` |
| 매칭 완료 | `chatting` | `chatting` |
| 본인이 나감 | `idle` | `home` |
| 상대가 나감 | `idle` | `ended` |
| 방 유지 시간 만료 | `idle` | `ended`로 전환하고 입력 차단 (프론트 연동 필요) |
| 연결 끊김 | 사용자 제거 | `home`과 안내 문구 |

서버에서 `idle`인 연결은 다시 매칭을 요청할 수 있다. 방이 끝나도 자동으로 대기열에 등록하지 않는다.

## 1. join_queue

```js
socket.emit("join_queue");
```

연결된 사용자가 `idle`이면 대기열에 한 번 등록하고 본인에게 `waiting`을 보낸다. 유효한 대기자가 두 명이면 등록 순서대로 선택하여 방을 만들고 두 사용자에게 `matched`를 보낸다.

각 사용자는 자신의 `waiting`을 `matched`보다 먼저 받는다. 대기 시간이 거의 없는 즉시 매칭에서도 순서는 같다. 한 방의 두 별명은 서로 다르며 직전 상대와 다시 매칭될 수도 있다. 대기 시간제한은 없다.

이미 `waiting` 또는 `chatting`인 사용자의 요청은 무시한다. `waiting` 확인도 반복해서 보내지 않는다. 한 연결이 자기 자신과 매칭되지 않는다.

## 2. leave_queue

```js
socket.emit("leave_queue");
```

`waiting`인 사용자를 대기열에서 제거하고 `idle`로 바꾼다. 취소 확인 이벤트는 없으므로 프론트는 기존 동작처럼 취소 즉시 홈으로 이동한다. `idle`이나 `chatting`에서 호출하면 무시한다.

**취소와 매칭이 겹친 경우:** 서버가 먼저 매칭을 완료했다면 `leave_queue`는 방을 닫지 않는다. 프론트는 현재 화면이 `waiting`이 아닐 때 도착한 `matched`를 무시하고 `leave_room`을 보내야 한다. 현재 `useChat.ts`에 이 처리가 있다. 그 사이 새 대기를 요청했다면 방에서 나간 뒤 `join_queue`를 다시 보낸다.

## 3. matched

```js
socket.on("matched", ({ myNickname, partnerNickname }) => {
  // 두 별명을 표시하고 이전 방의 화면 메시지 목록을 비운다.
});
```

예를 들어 A와 B가 매칭되면 다음과 같이 각자 관점으로 받는다.

```js
// A가 수신
{ myNickname: "졸린 수달", partnerNickname: "느긋한 고래" }

// B가 수신
{ myNickname: "느긋한 고래", partnerNickname: "졸린 수달" }
```

별명 값은 예시이며 서버에서 매번 선택한다. 응답에는 방 ID나 연결 ID를 포함하지 않는다.

## 4. send_message

```js
socket.emit("send_message", { text: "안녕하세요" });
```

| 필드 | 타입 | 조건 |
|---|---|---|
| `text` | string | `trim()` 후 길이 1~500 |

길이는 기존 프론트와 같은 JavaScript `string.length` 기준이다. 한글 `가`는 1, 이모지 `😀`는 2로 계산된다. 길이는 공백 제거 후 검사하며 500을 초과하면 자르지 않고 거절한다. 현재 프론트는 보내기 전에 500으로 잘라서 전달한다.

서버는 다음 요청을 무시한다.

- 본문 없음, `null`, `text` 누락 또는 문자열이 아닌 `text`
- 공백만 있는 문자열 또는 제한 초과 문자열
- `idle` 또는 `waiting` 사용자의 전송
- 실제 활성 방에 속하지 않은 사용자의 전송
- 만료 시각에 도달했거나 만료된 방의 전송

추가로 전달한 `roomId`, `sender`, `senderId`, `sentAt` 등은 사용하지 않는다. 메시지는 현재 소켓이 속한 방의 상대에게만 전달한다. 서버가 발신자와 전송 시각을 결정한다. 유효한 메시지는 DB에 저장하며 본문을 서버 로그에 남기지 않는다. 저장에 실패해도 README 정책에 따라 메시지는 전달한다.

만료 여부는 저장 전과 전달 직전에 검사한다. DB 작업 중 만료되었다면 저장된 행이 있더라도 화면으로 전달하지 않고 방을 종료한다. 타이머 콜백이 지연돼도 만료 후 전송을 허용하지 않는다.

## 5. new_message

```js
socket.on("new_message", ({ sender, text, sentAt }) => {
  // 이 이벤트를 받았을 때만 화면 목록에 추가한다.
});
```

| 필드 | 타입 | 의미 |
|---|---|---|
| `sender` | `"me"` 또는 `"partner"` | 수신자 기준 발신자 |
| `text` | string | 서버에서 앞뒤 공백을 제거한 내용 |
| `sentAt` | number | 서버가 생성한 Unix epoch 밀리초 (`Date.now()`) |

유효한 전송 요청 하나에 대해 발신자와 상대에게 각각 한 번 보낸다. 두 사람이 받는 `text`와 `sentAt`은 같고 `sender`만 다르다.

```js
// 발신자 수신
{ sender: "me", text: "안녕하세요", sentAt: 1798700400000 }

// 상대 수신
{ sender: "partner", text: "안녕하세요", sentAt: 1798700400000 }
```

다른 방의 사용자나 대기자에게는 전달하지 않는다. 화면은 전송 버튼을 누를 때 미리 추가하지 않고 `new_message` 수신 시 추가해야 중복 표시되지 않는다.

서버가 처리한 순서대로 양쪽에 이벤트를 보낸다. Socket.IO는 연결의 이벤트 순서를 유지하지만 연결이 끊기는 순간의 수신 완료를 보장하지는 않는다. DB 저장은 추가했지만 이 API에 자동 재전송이나 전송 요청 중복 제거는 없다. 같은 내용을 두 번 요청하면 두 메시지로 처리한다. [Socket.IO 전송 보장 문서](https://socket.io/docs/v4/delivery-guarantees/)

## 6. leave_room

```js
socket.emit("leave_room");
```

현재 채팅방을 닫고 두 사용자를 서버의 `idle` 상태로 바꾼다. 종료한 방과 Socket.IO 방 가입 정보를 정리한다. 상대에게만 `partner_left`를 보내고 본인에게는 별도 완료 이벤트를 보내지 않는다.

프론트는 본인의 나가기 동작에서는 홈으로 이동한다. 이미 방이 없는 경우와 중복 퇴장 요청은 무시한다. 대기 중에는 방이 없으므로 대기를 취소하려면 `leave_queue`를 사용해야 한다.

## 7. partner_left

```js
socket.on("partner_left", () => {
  // 입력을 막고 ended 화면으로 전환한다.
});
```

상대가 `leave_room`을 보내거나 연결이 끊겼을 때 수신한다. 데이터와 종료 사유 필드는 없다. 이미 서버에서 방이 정리된 상태이므로 추가 퇴장 요청 없이 `join_queue`로 새 상대를 찾을 수 있다.

현재 프론트는 기존 메시지를 화면에 남기고 입력만 막는다. 새로운 `matched`를 받으면 이전 목록을 비운다. 종료한 방·참여자·메시지는 DB에 보존한다. MVP에서는 기록 조회 API와 화면을 제공하지 않으며 새 방으로 이전 기록을 재전송하지 않는다.

## 8. 연결 해제

새로고침, 창 닫기, 명시적 `socket.disconnect()`, 네트워크 단절을 서버가 감지하면 공통 방 종료 처리를 수행한다. 대기열과 사용자 목록에서도 해당 연결을 제거한다. 네트워크 단절 감지에는 Socket.IO의 연결 확인 시간이 걸릴 수 있다.

Socket.IO 자체도 연결 해제 시 해당 소켓의 방 가입을 해제한다. 서버는 여기에 더해 서비스의 방·사용자 상태를 정리하고 상대에게 알린다. [Socket.IO 방 문서](https://socket.io/docs/v4/rooms/)

클라이언트는 `reconnection: false`로 자동 재연결을 끈다. 다시 시작할 때 연결하고 `connect`를 받은 뒤 `join_queue`를 보낸다. 기존 방 복구나 대화 기록 복구는 제공하지 않는다.

## 9. get_room_time: 현재 방의 만료 시각 조회

기본 흐름은 아래 room_time 이벤트의 자동 수신이다. 프론트에서 별도 시간 요청을 보내지 않아도 매칭 직후와 이후 5초마다 받는다. get_room_time은 수동 조회나 기존 호출 코드의 호환을 위해 유지한다.

매칭 시 서버가 `시작 시각 + 설정된 유지 시간`으로 만료 시각을 고정한다. 기본값은 120초이며 `ROOM_DURATION_SECONDS=300 node server/index.mjs`처럼 실행하면 300초로 변경된다. 코드의 기본값은 config.mjs에 있다. 조회와 주기 전송은 이 시각을 바꾸지 않으며 기존 matched의 형식도 유지한다. 프론트는 유지 시간을 하드코딩하지 않고 expiresAt과 remainingMs를 사용한다.

### 요청과 응답

요청 데이터 없이 응답 콜백만 넘긴다. 아래 두 방식 중 하나를 사용한다.

```js
socket.timeout(3000).emit("get_room_time", (error, response) => {
  if (error) {
    console.error("시간 조회 응답을 받지 못했습니다");
    return;
  }
  if (!response.ok) {
    console.error(response.error.code);
    return;
  }
  console.log(response.data);
});

// Promise 방식
const response = await socket.timeout(3000).emitWithAck("get_room_time");
```

성공:

```json
{
  "ok": true,
  "data": {
    "startedAt": 1800000000000,
    "expiresAt": 1800000120000,
    "serverNow": 1800000025000,
    "remainingMs": 95000
  }
}
```

| 필드 | 타입 | 의미 |
|---|---|---|
| `startedAt` | number | 방 생성 시각, Unix epoch 밀리초 |
| `expiresAt` | number | 고정된 만료 시각, Unix epoch 밀리초 |
| `serverNow` | number | 조회를 처리한 서버 시각, Unix epoch 밀리초 |
| `remainingMs` | number | `max(0, expiresAt - serverNow)` |

두 참여자의 expiresAt은 같고, 서로 다른 시점에 조회하면 serverNow와 remainingMs는 다를 수 있다. 재조회는 만료 시각을 연장하지 않는다. 방 ID나 상대 식별 정보는 응답하지 않는다.

실패:

```json
{ "ok": false, "error": { "code": "NOT_IN_ROOM" } }
```

| 코드/상황 | 동작 |
|---|---|
| `NOT_IN_ROOM` | 연결 직후, 대기 중, 퇴장·만료 후 등 현재 참여 중인 방이 없다. |
| `INVALID_REQUEST` | roomId 등 요청 데이터를 추가했다. 서버는 본인의 방만 조회한다. |
| 콜백 생략 | 응답 없이 무시한다. 서버 상태를 바꾸지 않는다. |
| 응답 시간 초과 | timeout 콜백의 error 또는 emitWithAck의 예외로 처리한다. |

서버 타이머가 아직 실행되지 않은 만료 경계에서 요청을 처리하면 성공 응답의 remainingMs가 0일 수 있다. 이어서 방을 정리하고 room_expired를 보낸다. 이미 정리된 방을 조회하면 NOT_IN_ROOM을 반환한다.

### room_time: 5초 주기 시간 수신

```js
socket.on("room_time", ({ startedAt, expiresAt, serverNow, remainingMs }) => {
  // React에서는 이 값을 state에 반영한다.
  setRemainingSeconds(Math.ceil(remainingMs / 1000));
});

socket.on("room_expired", () => {
  setRemainingSeconds(0);
  // 입력을 차단하고 ended로 전환한다.
});
```

room_time은 get_room_time 성공 응답의 data와 같은 필드를 직접 전달한다. ok/data 래퍼와 응답 콜백은 없다. 리스너는 매칭 전에 등록해야 matched 직후의 첫 시간을 받을 수 있다.

서버는 matched 다음에 즉시 한 번, 이후 5초 간격으로 해당 방의 두 사용자에게 같은 값을 보낸다. 남은 시간을 5초씩 차감해 보내는 것이 아니라 매번 서버의 실제 현재 시각으로 다시 계산한다. 다른 방과 대기자에게는 전달하지 않는다.

퇴장·연결 해제·만료 시 주기 전송 타이머를 취소한다. 설정된 유지 시간에는 별도 만료 타이머도 사용하므로 다음 5초 전송까지 기다리지 않고 방을 닫는다. 만료 시 room_expired를 받아 0으로 표시한다. 수신 핸들러는 현재 채팅 화면일 때만 적용하고 useEffect의 정리 함수에서 socket.off로 해제한다.

### 5초 연결 상태 확인

서버의 Socket.IO 옵션은 pingInterval=5000, pingTimeout=5000이다. 5초 간격의 ping에 대해 클라이언트 라이브러리가 자동으로 pong을 보낸다. 별도 프론트 ack 코드를 추가할 필요는 없다. 서버가 ping 후 5초 동안 응답을 받지 못하면 연결을 끊고 기존 disconnect 경로로 방·대기열·사용자와 DB 종료 시각을 정리한다. [Socket.IO heartbeat 설정](https://socket.io/docs/v4/server-options/#pinginterval)

시간을 전송했다는 사실만으로 수신 완료를 판단하지 않고, 연결 확인은 이 양방향 heartbeat로 수행한다. 실제 단절 감지 시점은 마지막 확인 시점과 네트워크·서버 상황에 따라 달라질 수 있다. 브라우저나 OS가 백그라운드 실행을 멈춰 pong 응답이 지연되면 같은 연결 해제 정책을 적용한다. 연결 해제 시 프론트는 기존처럼 홈으로 돌아간다.

## 10. room_expired: 만료 알림

```js
socket.on("room_expired", () => {
  // 카운트다운을 정리하고 남은 시간을 0으로 표시한다.
  // 메시지 입력을 막고 ended 상태로 전환한다.
});
```

매칭 후 설정된 유지 시간(기본 120초)이 지나면 서버가 양쪽에 한 번씩 보낸다. 데이터는 없다. 방과 타이머, Socket.IO 방 가입을 정리하고 두 사용자를 idle로 바꾼 뒤 알린다. DB에는 만료 시각을 ended_at으로 저장하며 이전 기록은 보존한다. 이후 join_queue로 새 상대를 찾을 수 있다. 만료에서는 partner_left를 함께 보내지 않는다.

명시적 퇴장·연결 해제·서버 정상 종료는 기존 공통 방 정리 과정에서 만료·시간 전송 타이머도 취소한다. 만료 시각 이후 처리되는 퇴장은 만료로 판정한다. 기존 client/ 파일은 수정하지 않았으므로 C가 room_time 및 room_expired 처리와 아래 타입을 추가해야 한다. get_room_time 호출은 선택 사항이다.

```ts
type RoomTime = { startedAt: number; expiresAt: number; serverNow: number; remainingMs: number };
type RoomTimeResponse =
  | { ok: true; data: RoomTime }
  | { ok: false; error: { code: "NOT_IN_ROOM" | "INVALID_REQUEST" } };

// ClientToServerEvents에 추가
// get_room_time: (reply: (response: RoomTimeResponse) => void) => void;
// ServerToClientEvents에 추가
// room_time: (data: RoomTime) => void;
// room_expired: () => void;
```

## 최소 사용 예시

실제 서버를 실행한 뒤 프로젝트 안에서 아래 코드를 `.mjs` 파일로 저장하고 두 터미널에서 실행하면 매칭과 인사 메시지 교환을 확인할 수 있다. 브라우저에서는 기존 `client/src/socket.ts`와 `useChat.ts`를 사용한다.

```js
import { io } from "socket.io-client";

const socket = io("http://localhost:3000", {
  autoConnect: false,
  reconnection: false,
});

socket.on("connect", () => socket.emit("join_queue"));
socket.on("waiting", () => console.log("대기 등록 완료"));
socket.on("matched", (info) => {
  console.log("매칭 완료", info);
  socket.emit("send_message", { text: "안녕하세요" });
});
socket.on("new_message", (message) => console.log(message));
socket.on("room_time", ({ remainingMs }) => console.log("남은 초", Math.ceil(remainingMs / 1000)));
socket.on("room_expired", () => console.log("시간이 만료되었습니다"));
socket.on("partner_left", () => console.log("상대가 나갔습니다"));
socket.on("connect_error", (error) => console.error(error.message));
socket.on("disconnect", (reason) => console.log("연결 해제", reason));
socket.connect();

// 대기 취소: socket.emit("leave_queue");
// 방 퇴장: socket.emit("leave_room");
// 새 상대 찾기: socket.emit("join_queue");
```

## 개발 중 실행

프로젝트 루트의 WSL Bash에서:

```bash
source ~/.nvm/nvm.sh
node server/index.mjs
```

프론트는 별도 터미널에서 `npm run dev:client`로 실행한다. 루트의 `npm run dev`는 mock 서버도 실행하므로 실제 서버와 함께 실행하지 않는다. 포트를 바꿀 경우 C와 프록시 대상을 맞춘다.

방·참여자·메시지 저장과 종료 시각 갱신은 SQLite로 구현했다. 저장 실패 시 채팅을 계속하고 오류 코드만 로그에 남긴다. 실패한 기록은 자동 재시도·보충하지 않는다. 자세한 스키마와 운영 방법은 [DB.md](./DB.md)에 있다.

설정 가능한 유지 시간과 자동 만료, 5초 주기 시간 전송·heartbeat와 시간 조회 API를 구현했고 main의 빌드된 프론트 제공 기능을 통합했다. 지난 대화 조회 API·화면과 실제 배포 작업은 포함하지 않았다. 실시간 상태는 단일 프로세스 메모리에 있으며 재시작 시 초기화되지만 DB 파일의 기록은 남는다.
