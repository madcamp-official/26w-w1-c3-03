# 회원가입·로그인

이번 요청의 id/pwd 입력을 기준으로 회원 등록과 로그인 세션을 구현했다. 이전 문서의 로그인 제외 방침은 이번 요청 범위에서 확장한다. 대화 횟수·추천·별점·업적 컬럼이나 집계 API는 만들지 않았다.

최신 main의 채팅·질문·미니게임 서버에 기존 회원 기능을 통합했다. 프론트와 공용 패키지는 수정하지 않았다. 현재 계정 화면은 이메일을 받는 미리보기이며 실제 회원 API를 호출하지 않는다. 이 문서는 아이디·비밀번호 방식의 백엔드 계약이다. 프론트 연동과 배포 담당자에게 필요한 확인 사항은 [AUTH_INTEGRATION.md](./AUTH_INTEGRATION.md)에 정리했다.

## 흐름과 범위

회원가입 → 로그인 → HttpOnly 세션 쿠키 발급 → 홈·소켓 연결 → 매칭·대화 순서이다. 회원가입 후 자동 로그인은 하지 않는다. 로그인 시 최근 로그인 시각을 저장한다. 기존 익명 채팅은 허용하고 로그인 후 연결한 소켓의 새 대화에 회원 ID를 연결한다.

## HTTP API

| Method | 경로 | 요청 | 성공 |
|---|---|---|---|
| POST | `/api/auth/signup` | JSON `{ id, pwd }` | 201, `{ ok: true, user }` |
| POST | `/api/auth/login` | JSON `{ id, pwd }` | 200, `{ ok: true, user }`와 세션 쿠키 |
| GET | `/api/auth/me` | 쿠키 자동 전달 | 200, `{ ok: true, user }` |
| POST | `/api/auth/logout` | 쿠키 자동 전달, 본문 불필요 | 204, 세션 취소·쿠키 제거 |

회원 응답 예시:

```json
{
  "ok": true,
  "user": {
    "userId": 1,
    "id": "camp_user",
    "createdAt": 1800000000000,
    "lastLoginAt": 1800000001000
  }
}
```

userId는 내부 정수 PK, id는 로그인 ID이다. 시각은 epoch 밀리초이며 가입 직후 lastLoginAt은 null이다. 비밀번호·해시·세션 토큰은 JSON 응답에 넣지 않는다. 원문 비밀번호는 DB와 로그에 저장하지 않는다. 인증 응답에는 Cache-Control: no-store를 적용한다.

### 입력 정책

정책은 auth/config.mjs, 검증은 auth/service.mjs에 모았다.

- id: 영문·숫자·밑줄·하이픈 3~30자. 앞뒤 공백을 제거하고 소문자로 저장한다. 대소문자로 별도 계정을 만들 수 없다.
- pwd: 회원가입은 Unicode 문자 기준 8~128자. 로그인은 기존 계정 검증을 위해 1~128자를 입력받아 저장된 비밀번호와 비교한다. 공백과 대소문자를 그대로 사용한다. 문자 종류를 강제하거나 잘라서 저장하지 않는다.
- signup/login의 Content-Type은 application/json이며 본문은 최대 4096바이트이다. 미확정 회원 속성을 추가로 보내도 저장하지 않는다.

회원가입 비밀번호의 최소 길이는 auth/config.mjs의 MIN_PASSWORD_LENGTH로 관리한다. DB에는 비밀번호 원문 대신 해시를 저장하므로 이번 최소 길이 변경에 DB 마이그레이션은 필요하지 않다.

### 프론트 호출 예시

```js
const response = await fetch("/api/auth/signup", {
  method: "POST",
  credentials: "same-origin",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ id, pwd }),
});
const result = await response.json();

// 로그인도 같은 형식으로 /api/auth/login에 보낸다.
// 성공하면 비밀번호 입력 상태를 비우고 홈에서 socket.connect()한다.
const me = await fetch("/api/auth/me", { credentials: "same-origin" });
await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
```

브라우저가 쿠키를 관리하므로 토큰을 localStorage에 복사하지 않는다. 현재 Vite 프록시는 /socket.io만 처리한다. 개발 중 위 요청을 쓰려면 C가 /api도 서버로 프록시해야 한다. npm run build 후 npm start로 같은 origin에서 화면과 API를 제공하면 추가 프록시는 필요 없다. 이 작업에서 client/vite.config.ts는 수정하지 않았다.

### 오류

```json
{ "ok": false, "error": { "code": "INVALID_CREDENTIALS" } }
```

| HTTP | 코드 | 의미 |
|---|---|---|
| 400 | INVALID_CREDENTIALS_FORMAT | id/pwd 누락 또는 타입 오류 |
| 400 | INVALID_ID | ID 형식 오류 |
| 400 | INVALID_PASSWORD_LENGTH | 비밀번호 길이 오류 |
| 400 | INVALID_JSON | JSON 또는 UTF-8 오류 |
| 401 | INVALID_CREDENTIALS | ID나 비밀번호 불일치. 틀린 항목은 구분하지 않는다. |
| 401 | UNAUTHORIZED | 세션 없음·만료·취소 또는 잘못된 쿠키 |
| 403 | ORIGIN_NOT_ALLOWED | 허용하지 않은 Origin |
| 409 | ID_ALREADY_EXISTS | 중복 ID |
| 413 | BODY_TOO_LARGE | 본문 크기 초과 |
| 415 | JSON_REQUIRED | JSON이 아닌 가입·로그인 요청 |
| 429 | TOO_MANY_ATTEMPTS | 요청 제한, Retry-After 초 이후 재시도 |
| 503 | AUTH_BUSY | 인증·비밀번호 해시 처리 한도 초과 |
| 503 | AUTH_UNAVAILABLE | DB를 사용할 수 없음 |
| 500 | INTERNAL_ERROR | 세부 내용을 노출하지 않는 서버 오류 |

잘못된 경로는 404, 잘못된 메서드는 405와 Allow 헤더를 반환한다. 로그아웃은 세션이 없어도 204이다. 가입·로그인 DB 쓰기 실패는 채팅 저장 실패와 달리 성공으로 처리하지 않는다.

## 세션과 비밀번호 구현

Node.js 내장 비동기 scrypt와 사용자별 무작위 salt를 사용한다. 해시 문자열에 방식·매개변수·salt·결과를 함께 저장하여 이후 검증 방식을 확장할 수 있다. 현재 N=32768, r=8, p=3은 OWASP에 제시된 scrypt 설정 중 하나이다. 해시 작업은 동시에 4개까지 처리한다. [OWASP 비밀번호 저장](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)

로그인마다 32바이트 무작위 토큰을 발급하고 DB에는 SHA-256 해시만 저장한다. 세션 기본 기간은 7일이다. 쿠키는 Path=/, HttpOnly, SameSite=Lax이며 NODE_ENV=production 또는 HTTPS AUTH_ORIGIN이면 Secure를 적용한다. 배포에서는 HTTPS를 사용한다. [OWASP 세션 관리](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

POST 요청의 Origin과 cross-site 표시를 검사한다. 기본은 요청 Host·프로토콜 기준이며 배포 주소는 AUTH_ORIGIN으로 지정한다. signup/login 요청은 연결 IP 기준 15분간 30회로 제한한다. 제한은 서버 메모리에 있고 재시작하면 초기화된다. 임의의 X-Forwarded-For를 신뢰하지 않으므로 프록시 뒤에서는 여러 사용자가 제한을 공유할 수 있다. 배포 구성에 맞춘 조정이 필요하다.

```dotenv
NODE_ENV=production
AUTH_ORIGIN=https://your-service.example
```

AUTH_ORIGIN에는 경로 없이 브라우저의 정확한 origin을 넣는다. 로컬에서는 기본 설정을 사용할 수 있다. 로그인은 현재 브라우저의 이전 세션을 교체하고 관련 소켓을 닫는다. 다른 브라우저의 세션까지 일괄 취소하지 않는다. 새 로그인에서 만료 세션을 정리하지만 대화 기록은 삭제하지 않는다.

현재 서비스에서는 AUTH_ORIGIN=https://flowcat.duckdns.org를 사용한다. HTTPS를 프록시에서 종료하고 Node 서버에는 HTTP로 전달하는 구성에서도 이 값을 지정해야 브라우저의 Origin을 올바르게 검증할 수 있다. 환경변수 파일은 자동으로 읽지 않으므로 프로세스 매니저의 환경에 주입하거나 node --env-file=server/.env server/index.mjs로 시작한다.

## Socket.IO 회원 연결

로그인 후 소켓을 연결하면 같은 origin의 쿠키가 자동 전달된다. 이미 익명 소켓이 있었다면 재연결해야 새 회원 세션을 읽는다. 기존 auth.clientId는 브라우저 식별용으로 계속 사용한다.

회원 ID는 auth.userId를 신뢰하지 않고 세션 DB에서 결정한다. 방 생성 시 participants.user_id에 연결하며 matched/new_message에 회원 정보를 추가하지 않는다. 상대에게 로그인 ID를 공개하지 않는다.

로그아웃·세션 교체·만료 시 해당 세션의 소켓을 끊고 공통 방 종료 처리를 수행한다. 소켓 요청을 받을 때도 세션을 검사한다. 유효하지 않은 세션 쿠키를 보낸 연결은 UNAUTHORIZED로 거절한다. 쿠키가 없는 익명 연결은 허용한다. 예전 익명 기록을 로그인 회원에게 임의로 이전하지 않는다.

## 스키마와 확장

users에는 id, login_id, password_hash, created_at, last_login_at만 둔다. auth_sessions에는 token_hash, user_id, created_at, expires_at을 둔다. participants.user_id는 nullable 외래키이며 기존 기록은 NULL을 유지한다.

| 계층 | 파일 | 확정된 변경을 추가할 위치 |
|---|---|---|
| 정책 | auth/config.mjs | ID·비밀번호 규칙, 세션 기간 |
| HTTP | auth/http.mjs | 경로·응답·쿠키 |
| 서비스 | auth/service.mjs | 검증·가입·로그인·공개 회원 필드 |
| 비밀번호 | auth/passwords.mjs | 저장과 검증 방식 |
| SQL | auth/repository.mjs | 회원·세션 쿼리와 로그인 트랜잭션 |
| 스키마 | db/migrations/ | 다음 번호의 SQL 파일 |

이미 적용한 001_accounts.sql을 수정해 새 컬럼을 반영하지 않는다. 필드가 확정되면 002_이름.sql을 추가하고 repository·서비스 공개 응답·테스트를 함께 수정한다. DB 컬럼이 생겼다고 응답에 자동 노출되지 않도록 공개 필드를 명시했다.

migrate.mjs는 버전과 이름을 schema_migrations에 기록하고 각 SQL과 버전 기록을 같은 트랜잭션으로 적용한다. 기존 대화 데이터를 초기화하거나 지우지 않는다. 아직 확정되지 않은 통계·업적 필드는 만들지 않았다.

## 실행과 검증

```bash
source ~/.nvm/nvm.sh
node server/db/init.mjs
npm start
```

서버 시작에서도 마이그레이션을 자동 적용한다. 테스트는 실제 SQLite 메모리·임시 파일을 사용하며 개발 DB에 테스트 계정을 만들지 않는다.

```bash
node --test server/test/*.test.mjs
```

전체 테스트에는 기존 채팅·DB·미니게임 검증과 회원 기능 16개가 포함된다. 회원 검증은 가입·동시 중복·해시·로그인·쿠키·세션 교체·만료·로그아웃·소켓 회원 연결·입력·Origin·요청 제한·DB 실패·기존 기록 마이그레이션과 HTTPS 배포 origin의 가입부터 로그아웃까지의 HTTP 흐름을 다룬다.
