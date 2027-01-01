# A 담당 Socket.IO 채팅 서버

JavaScript + Socket.IO 서버이다. 대기열·매칭·채팅·대화 저장에 더해 이번 요청으로 회원가입과 로그인을 추가했다. 이전 루트 문서의 로그인 제외 방침은 이번 요청 범위에서 확장한다. 소켓 계약은 [API.md](./API.md), DB 설계는 [DB.md](./DB.md), 회원 HTTP API와 스키마 확장 절차는 [AUTH.md](./AUTH.md)에 있다.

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
| 만료 시각 조회 API, 설정된 시간 만료와 이후 전송 차단 | 구현 |
| 5초마다 방 시간 전송·ping/pong 연결 확인 | 구현 |
| id/pwd 회원가입·로그인·내 정보·로그아웃 | 구현 |
| HttpOnly 회원 세션과 대화 참여자 회원 연결 | 구현 |

연결 후 `join_queue`를 보내면 `waiting`을 받는다. 두 명이 모이면 `matched`를 받고 `send_message`로 대화할 수 있다. 실제 브라우저 UI와 배포 환경의 검증은 팀원과 진행해야 한다.

현재 연결은 socket.id로 구분하고 DB에는 auth.clientId의 SHA-256 해시를 저장한다. main에서 반영한 clientId.ts가 브라우저 UUID를 보관하고 socket.ts가 연결 시 auth로 전달한다. 저장소를 사용할 수 없는 경우에는 프론트가 페이지 내 임시 ID를 사용한다. 지난 대화 조회 API는 포함하지 않았다. 방 유지 시간의 기본값은 120초이며 ROOM_DURATION_SECONDS로 변경한다. room_time으로 매칭 직후와 이후 5초마다 시간을 보내고 room_expired로 종료를 알린다.

## 파일 구조와 읽는 순서

```text
server/
├─ index.mjs                실행, PORT 설정과 오류 처리
├─ config.mjs               기본 유지 시간과 환경변수 설정 읽기
├─ app.mjs                  HTTP·Socket.IO 서버 생성, 접속 사용자 등록
├─ static.mjs               main에서 반영한 client/dist 파일 제공
├─ state.mjs                서버 상태와 자료구조
├─ identity.mjs             auth.clientId 검증과 SHA-256 해시
├─ auth/                    회원 정책·비밀번호·서비스·SQL·HTTP·소켓 세션
├─ db/
│  ├─ schema.sql            세 테이블, 외래키·인덱스·트리거
│  ├─ store.mjs             SQLite 초기화·저장·실패 처리
│  ├─ init.mjs              DB만 생성하는 실행 파일
│  ├─ migrate.mjs           기존 기록을 보존하는 버전별 변경 적용
│  └─ migrations/           001_accounts.sql 및 이후 변경 파일
├─ handlers/
│  ├─ queue.mjs             join_queue / leave_queue
│  ├─ chat.mjs              send_message / leave_room
│  ├─ room-time.mjs         get_room_time 요청과 콜백 응답
│  └─ disconnect.mjs        방 종료 후 사용자 제거
├─ services/
│  ├─ matching.mjs          유효한 대기자 두 명 선택
│  ├─ room-time.mjs         조회·주기 전송의 공통 시간 계산
│  └─ rooms.mjs             별명·방 생성과 공통 방 종료
├─ test/
│  ├─ app.test.mjs           HTTP·연결 테스트
│  ├─ chat.test.mjs          매칭·메시지·퇴장 통합 테스트
│  ├─ database.test.mjs      실제 DB 저장·제약·실패·보존 테스트
│  ├─ room-time.test.mjs     시간 조회·만료·전송 차단 테스트
│  ├─ room-time-push.test.mjs 5초 전송·방 격리·타이머 종료 테스트
│  ├─ heartbeat.test.mjs     ping/pong 설정과 응답 중단 시 정리 테스트
│  ├─ config.test.mjs        시간 설정 변경의 전체 흐름 적용 테스트
│  ├─ auth.test.mjs          회원·세션·소켓 회원 연결·마이그레이션 테스트
│  └─ helpers.mjs            테스트 서버·클라이언트 도우미
├─ API.md                    팀원 전달용 API 명세
├─ DB.md                     DB 설계와 실행 안내
├─ AUTH.md                   회원 API·입력 정책·필드 확장 방법
├─ .env.example              선택적 환경변수 예시
├─ .gitignore                DB 파일 제외
└─ README.md
```

루트 package.json, client/, mock-server/, 기존 backend/는 수정하지 않는다. 서버는 루트 package.json에 이미 선언된 의존성을 사용하므로 server/package.json을 추가하지 않는다.

## 실행 방법

Windows에서 WSL을 열고 프로젝트 루트로 이동한다. 아래 명령은 모두 프로젝트 루트의 WSL Bash에서 실행한다.

```bash
source ~/.nvm/nvm.sh
npm ci
node server/index.mjs
```

기본 포트는 3000이며 환경변수로 바꿀 수 있다.

채팅방 유지 시간은 초 단위 환경변수 ROOM_DURATION_SECONDS로 바꾼다. 예를 들어 300초(5분)로 실행하려면 다음과 같이 지정한다.

```bash
ROOM_DURATION_SECONDS=300 node server/index.mjs
```

server/.env를 사용하는 경우 `ROOM_DURATION_SECONDS=300`을 적고 `node --env-file=server/.env server/index.mjs`로 실행한다. 코드의 기본값은 config.mjs의 DEFAULT_ROOM_DURATION_SECONDS 한 곳에서 변경한다. 적용하려면 서버를 재시작해야 하며 진행 중인 방의 시간을 동적으로 연장하지 않는다. 재시작하면 현재 연결과 방은 종료된다.

유효한 값은 1~2147483 사이의 정수(초)이다. 이 설정은 시간 조회·주기 전송·메시지 만료 검사·자동 종료에 모두 적용되며, 시간 전송과 연결 확인의 5초 간격에는 영향을 주지 않는다.

서버 실행 시 기본 DB인 `server/data/campfire.sqlite`를 자동으로 생성한다. DB만 먼저 생성하려면 `node server/db/init.mjs`를 실행한다. DB 경로는 `DB_PATH`로 변경한다.

```bash
DB_PATH=./server/data/dev.sqlite node server/index.mjs
```

Node.js 내장 node:sqlite를 사용하므로 별도 DB 패키지는 없다. 프로젝트의 Node.js 최소 버전은 루트 package.json 기준 22.13.0이다. 현재 WSL의 Node.js 26.15.1에서 검증했다. 환경변수 파일을 사용하려면 `node --env-file=server/.env server/index.mjs`처럼 명시한다.

```bash
PORT=3001 node server/index.mjs
```

자동 재시작이 필요하면 다음 명령을 사용한다.

```bash
node --watch server/index.mjs
```

프론트는 다른 터미널에서 `npm run dev:client`로 실행한다. 기존 Vite 설정은 `/socket.io`를 `http://localhost:3000`으로 전달한다. 다른 포트를 사용하면 프록시 대상도 맞아야 하므로 C와 조율한다.

루트의 `npm run dev`는 mock 서버까지 실행한다. 실제 서버와 mock 서버를 같은 포트에서 동시에 실행하지 않는다. main에서 반영한 정적 파일 제공 기능을 사용하려면 `npm run build` 후 `npm start`를 실행한다. 하나의 HTTP 서버가 client/dist와 Socket.IO를 함께 제공한다. 빌드하지 않은 경우 GET /는 기존 실행 확인용 텍스트를 반환한다.

## 개념과 설계

- `httpServer`는 HTTP 요청을 받고 `io`는 같은 서버에서 Socket.IO 연결을 처리한다.
- 서버의 `connection` 콜백에 전달되는 `socket`은 브라우저 연결 하나를 나타낸다.
- `createChatServer()`는 서버를 만들기만 하고 포트는 열지 않는다. 실제 실행은 index.mjs가 담당한다.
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
7. **시간 조회와 만료**: 방 생성 시 startedAt + roomDurationMs로 expiresAt을 고정하고 타이머를 등록한다. roomDurationMs는 ROOM_DURATION_SECONDS를 밀리초로 변환한 값이며 미지정 시 config.mjs의 기본값을 사용한다. get_room_time은 현재 방의 시각을 콜백으로 반환한다. 만료 시 두 사용자에게 room_expired를 보내고 종료한다. 메시지 처리에서도 시간을 검사하므로 타이머 지연 중에도 만료 후 전달을 막는다. 퇴장 시 타이머를 취소한다.
8. **주기 전송과 연결 확인**: matched 직후와 이후 5초마다 room_time을 해당 방에 보낸다. Socket.IO 자체 heartbeat도 5초 ping, 5초 pong 대기 시간으로 설정했다. pong 응답이 없으면 기존 disconnect 처리를 수행한다. 시간 이벤트의 별도 ack는 필요 없다.

취소보다 매칭이 먼저 처리되면 leave_queue는 채팅방을 닫지 않는다. 현재 프론트는 취소된 화면에서 matched를 받으면 leave_room을 보내도록 되어 있다. 이 두 경로를 통합 테스트한다.

## 유지해야 하는 이벤트 계약

| 방향 | 이벤트 | 데이터 |
|---|---|---|
| 클라이언트 → 서버 | join_queue | 없음 |
| 클라이언트 → 서버 | leave_queue | 없음 |
| 클라이언트 → 서버 | send_message | `{ text }` |
| 클라이언트 → 서버 | leave_room | 없음 |
| 클라이언트 → 서버 | get_room_time | 응답 콜백만 전달 (API.md 참고) |
| 서버 → 클라이언트 | waiting | 없음 |
| 서버 → 클라이언트 | matched | `{ myNickname, partnerNickname }` |
| 서버 → 클라이언트 | room_time | `{ startedAt, expiresAt, serverNow, remainingMs }` |
| 서버 → 클라이언트 | new_message | `{ sender: "me" 또는 "partner", text, sentAt }` |
| 서버 → 클라이언트 | partner_left | 없음 |
| 서버 → 클라이언트 | room_expired | 없음 |

같은 방의 두 별명은 달라야 한다. 메시지의 앞뒤 공백을 제거하고 빈 문자열과 500자 초과 입력은 거절한다. 보낸 사람에게도 new_message를 보내야 한다. sentAt은 서버가 만든 밀리초 단위 숫자이다. 메시지 내용을 서버 로그에 남기지 않는다.

## 테스트와 예외 상황

별도 서버 실행 없이 프로젝트 루트에서 다음 명령으로 실행한다.

```bash
node --test server/test/*.test.mjs
```

63개 테스트로 정적 파일·기존 채팅·DB·타이머에 더해 회원가입·로그인·세션·소켓 회원 연결과 기존 기록 마이그레이션을 확인했다. 테스트는 독립된 메모리 SQLite 또는 임시 파일을 사용해 운영 DB와 섞이지 않는다. 잘못된 이벤트가 전달되지 않았는지 검사할 때는 임의의 sleep 대신 테스트 전용 수신 표식을 사용한다.

시간 테스트는 서버 생성 옵션 now, roomDurationMs, roomTimeIntervalMs로 시간을 제어한다. 일반 테스트는 외부 환경변수의 영향을 받지 않도록 유지 시간을 고정하고, 별도 설정 테스트는 실제 환경변수로 300초를 적용한다. 기본 5초 재전송은 실제 5초를 기다려 확인한다. heartbeat는 핸드셰이크의 5000ms 설정을 검사하고 별도 테스트에서 짧은 간격으로 실제 pong 중단과 정리를 검증한다. 일반 실행의 유지 시간 기본값은 120초, 시간 전송·ping 간격·pong 제한은 각각 5초이다.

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

실제 브라우저 UI 동작과 배포 환경은 아직 검증하지 않았다. 개발 중에는 Vite를 함께 실행하거나 npm run build 후 서버에서 화면을 제공할 수 있다. 재시작 시 실시간 연결과 활성 방은 초기화되지만 DB 기록은 남는다. Ctrl+C 또는 SIGTERM으로 정상 종료하면 활성 방의 종료 시각을 저장하고 DB를 닫는다.

프론트의 room_time과 room_expired 수신 화면은 C의 연동이 필요하다. 기존 matched의 데이터 형식은 유지했으며 예시와 TypeScript 추가 타입은 API.md에 있다. 서버는 5초마다 시간을 보내며, 프론트에서 get_room_time을 주기적으로 요청할 필요는 없다.

main의 홈·종료 화면에는 대화를 저장하지 않는다는 문구가 남아 있지만 실제 서버는 DB에 저장한다. 이 문구는 담당자 B·C의 수정이 필요하며, main 병합 과정에서 프론트를 임의로 변경하지 않았다.

회원 화면과 개발용 /api 프록시는 프론트 담당자의 연동이 필요하다. 업적·대화 횟수·추천·별점 필드는 생성하지 않았다. 확정된 회원 필드는 AUTH.md의 마이그레이션 절차로 추가한다.
