# A 담당 Socket.IO 채팅 서버

JavaScript + Socket.IO 서버이다. 대기열, 2인 매칭, 메시지 전달·방 종료, 회원·세션, 도감·업적과 관리자 기능을 제공한다. 프론트 팀원용 계약은 [API.md](./API.md), 관리자 삭제 버튼을 만드는 방법은 [API.md의 안내](./API.md#프론트에서-관리자-삭제-버튼-만들기), 미니게임 플레이 통계에서 프론트와 백엔드가 할 일은 [GAME-PLAYS.md](./GAME-PLAYS.md), SQLite 설명은 [DB.md](./DB.md)에 있다.

저장소는 `DB_DRIVER=sqlite|dynamodb`로 선택한다. 기본값과 아직 전환하지 않은 운영 서버는 SQLite다. DynamoDB 어댑터·이전 도구와 개발 테이블 검증은 구현했다. [DYNAMODB.md](./DYNAMODB.md)에 설계와 실행 방법, [운영 전환 절차](./ops/CUTOVER.md)에 남은 운영 작업이 있다.

## 현재 구현 범위

| 구분 | 상태 |
|---|---|
| HTTP 서버, Socket.IO 연결 | 구현 |
| 연결별 사용자 등록과 연결 해제 시 사용자 제거 | 구현 |
| users / waitingQueue / rooms 저장소 | 구현 |
| 기존 프론트의 이벤트 계약 | 구현 |
| 대기열 등록·취소와 2인 매칭 | 구현 |
| 별명 생성, 방 생성·종료 | 구현 |
| 메시지 검증·양쪽 전달 | 구현 |
| 방에서 나가거나 연결이 끊겼을 때 상대에게 알림 | 구현 |
| 방·참여자·메시지 저장과 종료 시각 갱신 | 구현 |
| 브라우저 ID 해시 저장, 저장 실패 시 채팅 지속 | 구현 |

연결 후 `join_queue`를 보내면 `waiting`을 받는다. 두 명이 모이면 `matched`를 받고 `send_message`로 대화할 수 있다. 실제 브라우저 UI와 배포 환경의 검증은 팀원과 진행해야 한다.

현재 연결은 socket.id로 구분하고 DB에는 auth.clientId의 SHA-256 해시를 저장한다. 익명 대화 참여자에 회원 ID를 추가하지 않는다. 방의 시간과 게임 중 정지·재개는 chatClock.mjs가 처리한다. 지난 대화 조회 API는 제공하지 않는다.

## 파일 구조와 읽는 순서

```text
server/
├─ index.mjs                실행, PORT 설정과 오류 처리
├─ app.mjs                  HTTP·Socket.IO 서버 생성, 접속 사용자 등록
├─ state.mjs                서버 상태와 자료구조
├─ identity.mjs             auth.clientId 검증과 SHA-256 해시
├─ db/
│  ├─ schema.sql            SQLite 테이블·외래키·인덱스·트리거
│  ├─ store.mjs             SQLite 초기화·저장·실패 처리
│  ├─ init.mjs              SQLite만 생성하는 실행 파일
│  ├─ accounts.mjs          인증 저장소 인터페이스
│  └─ dynamodb/             SDK 클라이언트, 인증·진행도·관리자·채팅, 이전 도구
├─ handlers/
│  ├─ queue.mjs             join_queue / leave_queue
│  ├─ chat.mjs              send_message / leave_room
│  └─ disconnect.mjs        방 종료 후 사용자 제거
├─ services/
│  ├─ matching.mjs          유효한 대기자 두 명 선택
│  └─ rooms.mjs             별명·방 생성과 공통 방 종료
├─ test/
│  ├─ app.test.mjs           HTTP·연결 테스트
│  ├─ chat.test.mjs          매칭·메시지·퇴장 통합 테스트
│  ├─ database.test.mjs      실제 DB 저장·제약·실패·보존 테스트
│  └─ helpers.mjs            테스트 서버·클라이언트 도우미
├─ API.md                    팀원 전달용 API 명세
├─ DB.md                     DB 설계와 실행 안내
├─ GAME-PLAYS.md             미니게임 플레이 통계: 프론트와 백엔드가 할 일
├─ .env.example              선택적 환경변수 예시
├─ .gitignore                DB 파일 제외
└─ README.md
```

루트 package.json과 client/는 이 변경에서 직접 수정하지 않았다. 기존 HTTP·Socket.IO 의존성은 루트에, AWS SDK는 server/package.json과 lockfile에 둔다. 자동 배포 담당자는 서버 의존성 설치도 배포 과정에 포함해야 한다.

## 실행 방법

Windows에서 WSL을 열고 프로젝트 루트로 이동한다. 아래 명령은 모두 프로젝트 루트의 WSL Bash에서 실행한다.

```bash
source ~/.nvm/nvm.sh
npm ci
npm ci --prefix server
node server/index.mjs
```

기본 포트는 3000이며 환경변수로 바꿀 수 있다.

서버 실행 시 기본 DB인 `server/data/campfire.sqlite`를 자동으로 생성한다. DB만 먼저 생성하려면 `node server/db/init.mjs`를 실행한다. DB 경로는 `DB_PATH`로 변경한다.

```bash
DB_PATH=./server/data/dev.sqlite node server/index.mjs
```

Node.js 22.16 이상인 22.x 또는 24 이상을 사용한다. SQLite에는 내장 node:sqlite를 사용한다. server/index.mjs와 관리자 CLI는 server/.env가 있으면 읽으며 이미 설정된 환경변수를 우선한다. DynamoDB 실행·이전 방법은 [DYNAMODB.md](./DYNAMODB.md)의 14절을 따른다.

```bash
PORT=3001 node server/index.mjs
```

자동 재시작이 필요하면 다음 명령을 사용한다.

```bash
node --watch server/index.mjs
```

프론트는 다른 터미널에서 `npm run dev:client`로 실행한다. 기존 Vite 설정은 `/socket.io`를 `http://localhost:3000`으로 전달한다. 다른 포트를 사용하면 프록시 대상도 맞아야 하므로 C와 조율한다.

루트의 `npm run dev`는 mock 서버까지 실행한다. 실제 서버와 mock 서버를 같은 포트에서 동시에 실행하지 않는다. 실행 명령이나 배포 설정의 변경은 담당자 C와 조율한다. 운영 서버는 client/dist의 빌드 결과도 제공한다.

## 개념과 설계

- `httpServer`는 HTTP 요청을 받고 `io`는 같은 서버에서 Socket.IO 연결을 처리한다.
- 서버의 `connection` 콜백에 전달되는 `socket`은 브라우저 연결 하나를 나타낸다.
- `await createChatServer()`는 저장소를 준비하고 서버를 만들며 포트는 열지 않는다. 실제 실행은 index.mjs가 담당한다. DynamoDB 설정·SCHEMA 마커 검증이 실패하면 시작하지 않는다.
- 서버마다 새로운 상태 저장소를 만들므로 테스트 간 사용자가 섞이지 않는다.
- `users`는 `socket.id -> { status, roomId }` 형식의 Map이다.
- 서버 상태는 `idle / waiting / chatting`이다. 상대가 나갔을 때 프론트가 보여주는 `ended`와 구분한다.
- `waitingQueue`는 삽입 순서를 유지하는 Set으로, 같은 연결 ID의 중복 저장을 막는다. 채팅 중 재등록 등의 상태 검사도 함께 필요하다.
- `rooms`는 내부 UUID로 실시간 방을 관리하고, 각 방의 databaseRecord에 DB 정수 ID와 참여자 ID 매핑을 보관한다. 실제 구조는 state.mjs와 services/rooms.mjs를 참고한다.
- 방 생성은 두 사용자 상태와 방 가입을 완료한 뒤 matched를 보낸다. 종료는 방 삭제와 두 상태 초기화를 완료한 뒤 partner_left를 보낸다.
- 연결 해제 시 방 종료를 먼저 처리한 다음 대기열과 사용자 목록에서 제거한다.
- 기본 메모리 어댑터와 단일 Node.js 프로세스, 동기 SQLite를 사용한다. 상태 변경과 저장 중 await가 없어 같은 작업의 중간에 다른 요청이 실행되지 않는다. 비동기 DB나 외부 어댑터로 바꾸면 처리 순서를 다시 설계해야 한다.

## 코드가 동작하는 순서

1. **대기열**: queue.mjs가 IDLE 상태인지 확인하고 Set에 등록한다. WAITING으로 바꾸고 waiting을 먼저 보낸다. 중복 요청은 무시하며 leave_queue는 WAITING인 사용자만 취소한다.
2. **매칭**: matching.mjs가 연결이 살아 있는 대기자를 삽입 순서대로 두 명 선택한다. rooms.mjs는 UUID 방 ID와 서로 다른 별명을 만들고 상태·방 가입을 완료한 뒤 matched를 보낸다. UUID는 내부 방 식별자이며 클라이언트에게 전달하지 않는다.
3. **메시지**: chat.mjs가 trim과 500자 제한, 현재 방 멤버 여부를 확인한다. 서버에서 상대와 sender를 결정하여 양쪽에 같은 sentAt으로 각각 한 번 보낸다. 문자열 길이는 프론트와 같은 JavaScript length 기준이다.
4. **방 종료**: leave_room과 disconnect가 closeRoom을 함께 사용한다. 방 삭제와 상태 초기화, Socket.IO 방 탈퇴 후 남은 상대에게 partner_left를 보낸다. 두 번 호출되어도 중복 알림이 발생하지 않는다.
5. **DB 저장**: 방과 두 참여자를 한 트랜잭션으로 저장하고 유효한 메시지마다 한 행을 저장한다. 퇴장·연결 해제 시 종료 시각을 갱신한다. 실패는 코드만 로그에 남기며 채팅을 중단하지 않는다.
6. **재매칭**: 방이 닫히면 연결된 두 사용자는 서버에서 IDLE이 된다. 프론트의 새 상대 찾기는 다시 join_queue를 보낸다. 기존 방과 메시지는 DB에 보존하지만 새 방으로 재전송하지 않는다.

취소보다 매칭이 먼저 처리되면 leave_queue는 채팅방을 닫지 않는다. 현재 프론트는 취소된 화면에서 matched를 받으면 leave_room을 보내도록 되어 있다. 이 두 경로를 통합 테스트한다.

## 유지해야 하는 이벤트 계약

| 방향 | 이벤트 | 데이터 |
|---|---|---|
| 클라이언트 → 서버 | join_queue | 없음 |
| 클라이언트 → 서버 | leave_queue | 없음 |
| 클라이언트 → 서버 | send_message | `{ text }` |
| 클라이언트 → 서버 | leave_room | 없음 |
| 서버 → 클라이언트 | waiting | 없음 |
| 서버 → 클라이언트 | matched | `{ myNickname, partnerNickname, startedAt, topicOffset }` |
| 서버 → 클라이언트 | new_message | `{ sender: "me" 또는 "partner", text, sentAt }` |
| 서버 → 클라이언트 | partner_left | 없음 |

같은 방의 두 별명은 달라야 한다. 메시지의 앞뒤 공백을 제거하고 빈 문자열과 500자 초과 입력은 거절한다. 보낸 사람에게도 new_message를 보내야 한다. sentAt은 서버가 만든 밀리초 단위 숫자이다. 메시지 내용을 서버 로그에 남기지 않는다.

## 테스트와 예외 상황

별도 서버 실행 없이 프로젝트 루트에서 다음 명령으로 실행한다.

```bash
node --test server/test/*.test.mjs
```

28개 통합 테스트로 HTTP·연결, 매칭·메시지·방 격리·퇴장에 더해 DB 저장·해시·외래키·트랜잭션·파일 보존·저장 실패 처리를 확인했다. 테스트는 독립된 메모리 SQLite 또는 임시 파일을 사용해 운영 DB와 섞이지 않는다. 실제 Socket.IO 클라이언트를 사용하고 테스트마다 빈 포트를 할당한다. 잘못된 이벤트가 전달되지 않았는지 검사할 때는 임의의 sleep 대신 테스트 전용 수신 표식을 사용한다.

| 상황 | 확인할 내용 |
|---|---|
| node / npm을 찾을 수 없음 | WSL에서 nvm을 불러왔는지 확인한다. |
| ERR_MODULE_NOT_FOUND | 프로젝트 루트에서 npm ci를 실행한다. |
| EADDRINUSE | mock 서버나 이전 서버가 같은 포트를 쓰는지 확인한다. |
| 잘못된 PORT | 1~65535 사이의 정수를 사용한다. 잘못된 값이면 실행하지 않는다. |
| 클라이언트 connect_error | 서버 실행 여부, 주소와 포트를 확인한다. |
| join_queue에 waiting이 오지 않음 | 이미 WAITING 또는 CHATTING인지, 실제 서버 대신 mock 서버에 붙었는지 확인한다. |
| send_message에 응답 없음 | 채팅방 소속 여부와 text 타입·공백·500자 제한을 확인한다. 잘못된 요청은 무시한다. |
| INVALID_CLIENT_ID | auth.clientId가 전달되었다면 UUID v4 문자열인지 확인한다. |
| `[db] ... failed` | DB 경로·권한·파일 잠금을 확인한다. 채팅은 계속되지만 실패한 기록은 저장되지 않는다. |

실제 브라우저 연동과 배포는 아직 검증하지 않았다. 이 서버는 프론트 정적 파일을 제공하지 않으므로 개발 중에는 Vite를 함께 실행한다. 재시작 시 실시간 연결과 활성 방은 초기화되지만 DB 기록은 남는다. Ctrl+C 또는 SIGTERM으로 정상 종료하면 활성 방의 종료 시각을 저장하고 DB를 닫는다.
