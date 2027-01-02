# EC2의 SQLite를 DynamoDB로 전환하는 설계와 구현

이 문서는 회원·세션, 채팅, 도감·업적, 관리자·운영 데이터를 DynamoDB로 이전하기 위한 설계와 구현 기록이다. 구현에는 main `858dd46`의 게임·재대화·업적 변경까지 반영했다. 운영 EC2의 실제 실행 커밋·DB 규모·프로세스 관리는 운영 전환 전에 별도로 조사한다.

**운영 서버는 아직 SQLite를 사용한다.** 개발용 DynamoDB 테이블·EC2 역할 연결·EC2 내부 원격 점검은 완료했고, 저장 어댑터·이전 도구도 구현했다. 기본 DB_DRIVER는 sqlite다. 마지막 단계의 운영 데이터 적재·설정 변경·재시작은 [운영 전환 절차](./ops/CUTOVER.md)에 따라 진행한다.

설계의 기준은 [SQL 스키마](./db/schema.sql), [인증 구현](./auth.mjs), [API 명세](./API.md), [채팅 저장 구현](./db/store.mjs)와 해당 테스트다. 예전 초안의 `id/pwd`, 숫자 회원 ID, `users/auth_sessions` 모델은 현재 인증 모델에 적용하지 않는다. API 문서와 코드가 다르면 코드·테스트를 확인하고 계약을 맞춘다.

## 1. 목적과 범위

게시판 보완: 현재 구현은 [게시판 저장·이전 문서](./ops/BOARD-DYNAMODB.md)에 따라 board_entries도 보존한다. 기존 16개 테이블만 있는 과거 백업과 게시판이 추가된 17개 테이블 백업을 지원하며 다른 미등록 테이블은 거절한다. 운영 전환은 아직 실행하지 않았다.

EC2의 Node.js 서버가 AWS SDK v3로 DynamoDB를 읽고 쓴다. 프론트는 기존 HTTP·Socket.IO 서버를 이용한다.

~~~mermaid
flowchart LR
    Browser[브라우저] -->|HTTP / Socket.IO| Server[EC2 Node.js 서버]
    Server --> Memory[접속자·대기열·활성 방·게임·타이머]
    Server --> Repository[비동기 저장 모듈]
    Repository -->|AWS SDK / HTTPS / EC2 역할| DB[(DynamoDB)]
~~~

- 접속자·대기열·활성 방·게임판·만료 판단은 단일 Node 프로세스의 메모리에서 관리한다. 재접속 복구는 이번 전환의 기능이 아니다.
- 회원·도감·업적·대화·운영 기록은 서버 재시작 이후에도 보존한다.
- **채팅 참여자와 로그인 계정을 새로 연결하지 않는다.** 현재 participants에는 회원 참조가 없다. 대기 등록의 계정 정보는 세션 종료 시 대기를 취소하기 위한 메모리 상태로만 사용한다.
- 현재 존재하는 도감·업적·관리자 기능을 함께 전환한다. 추천·별점이나 새로운 회원 프로필 필드는 추가하지 않는다.
- A의 백엔드 범위에서 구현한다. 프론트 계약이나 다른 담당자의 파일 변경이 필요하면 먼저 협의한다.

## 2. 현재 기능과 보존할 계약

| 영역 | 현재 테이블·구현 | 유지할 동작 |
|---|---|---|
| 회원 | accounts, account_activity / auth.mjs | 기존 비밀번호·아이디, 가입일·최근 로그인 |
| 세션·관리자 | sessions, administrators, admin_events | 7일 쿠키, 로그아웃, 관리자 권한, 전체 세션 종료, 감사 기록 |
| 채팅 | rooms, participants, messages | 방·두 참여자 저장, 메시지 격리·순서, 종료 후 기록 보존 |
| 도감 | cat_album, album_encounters, album_imports / album.mjs | 계정별 도감, 게스트 병합, 만남 재시도 중복 방지, 읽음 처리 |
| 업적 | achievement_counts, achievement_secrets / achievements.mjs | 출처별 최댓값의 합계, 비밀 업적 중복 방지 |
| 관리자 조회 | admin.mjs | 회원 검색·필터·정렬·페이지, 한국 시간 통계, 보안·오류 조회 |
| 상태·진단 | server_events, client_errors, album_error_details | readiness, 제한된 진단 수집·보관, 미저장 오류 버퍼 |

### 2.1 인증 인터페이스

- 가입·로그인 본문은 `{ username, password }`다.
- 아이디는 `/^[a-zA-Z0-9_]{4,20}$/`이고 대소문자를 구분하지 않는다. 공백을 자동 제거하거나 하이픈을 허용하지 않는다.
- 비밀번호는 JavaScript `string.length` 기준으로 가입 8~20자, 로그인 8~128자다. 공백·대소문자를 보존한다.
- 현재 비밀번호 검증은 scrypt `N=32768, r=8, p=3`, salt 16바이트, 결과 32바이트다. 원본 salt·password_hash BLOB을 DynamoDB Binary로 보존한다.
- 관리자 비밀번호 변경의 next는 기존과 다르고 공백만으로 이루어지지 않은 12~128자다. 일반 가입 규칙과 구분한다.
- 쿠키는 `flow_session`이며 토큰은 32바이트 난수의 64자리 hex다. DB에는 SHA-256 해시만 저장한다. 쿠키 속성·경로·HTTPS 처리를 유지한다.
- 가입 201, 로그인·로그아웃 200을 유지한다. `GET /api/auth/me`는 비로그인일 때도 **200과 `{ username: null }`**을 반환한다. 관리자에게만 isAdmin을 추가한다.
- 로그인된 /me의 sessionId는 토큰 해시이며 대기 등록용이다. 이를 HTTP 로그인 자격으로 받아서는 안 된다.
- 입력 400, 인증 실패 401, 관리자 접근 거부 403, 중복 아이디 409, 제한 429, 저장소 장애 503과 오류 본문 `{ error: 안내문구 }`를 유지한다.

저장 속성의 camelCase 이름을 응답에 그대로 노출하지 않는다. 예를 들어 durationMs는 기존 일별 통계의 duration, registeredAt·lastLoginAt은 관리자 응답의 registered_at·last_login으로 변환하는 DTO 계층을 둔다. 기존 응답 키·null·정렬·자료형을 계약 테스트로 고정한다.

## 3. 접근 패턴

실제 RPS·회원 수·세션 수·평균 항목 크기는 아직 측정하지 않았다. 아래 빈도는 호출 시점이며 수치 성능 보장이 아니다. 운영 EC2 실측으로 읽기 예산·타임아웃을 확정한다.

| 번호 | 호출 시점·목적 | API·읽기/쓰기 범위 | 정합성·인가 |
|---|---|---|---|
| A1 | 가입·로그인: 회원 찾기 | PROFILE GetItem 1개 | 강한 읽기, 해시·salt는 서버 내부 전용 |
| A2 | 가입: 유일한 회원 생성 | 회원·목록·가입 통계 트랜잭션 | 같은 키의 조건부 생성 |
| A3 | 로그인·로그아웃·대기: 세션 처리 | SESSION과 PROFILE GetItem, 세션·역참조 쓰기 | 강한 읽기, 만료·회원 세션 버전 검증 |
| A4 | 관리자 API·CLI: 권한 변경 | PROFILE 조건부 변경·감사 기록 | 현재 관리자 권한, 대상 권한 재검사 |
| A5 | 매칭: 방·참여자 생성 | META·참여자 2개·통계 트랜잭션 | 서버가 정한 방과 두 소켓 |
| A6 | 메시지: 저장 | 방·참여자 조건, 메시지·통계 트랜잭션 | 현재 소켓의 방·상대·시간 |
| A7 | 퇴장·만료: 종료 | META·종료 통계 조건부 갱신 | 종료는 한 번만 반영 |
| A8 | 도감 동기화 | ALBUM 1개, 중복 방지 항목, version 갱신 | 세션 계정과 owner 일치 |
| A9 | 업적 동기화 | 출처 항목·합계 항목 트랜잭션 | 출처별 최댓값과 증가분 |
| A10 | 관리자 회원·세션 조회 | MEMBERS 파티션과 계정별 세션 역참조 Query | 관리자 전용, 만료·현재 버전 제외 |
| A11 | 관리자 7·14·30일 통계 | 날짜·분산 번호별 COUNTS BatchGetItem | 한국 시간, 개인정보 없는 집계 |
| A12 | 관리자 보안 조회 | 감사 기록 Query, 최신 50개 | 현재 관리자 권한 |
| A13 | 진단 수집·오류 조회 | 제한된 슬롯 Put/Query | 수집 입력·분당 제한, 조회는 관리자 |
| A14 | healthz·상태 화면 | 실제 읽기 probe·저장 모듈 상태·오류 조회 | 민감 정보 없는 상태 응답 |
| A15 | 이전·검증 | 원본 readOnly 전체 읽기·대상 검산 | 운영 작업 전용 |

Query는 필요한 범위의 `LastEvaluatedKey`를 처리한다. 일반 요청에서 전체 테이블 Scan을 기본 흐름으로 사용하지 않는다. 대화 조회 API는 추가하지 않는다. 내부 검증은 방 PK와 MESSAGE 접두사로 조회할 수 있지만, 공개 기록 조회는 별도의 소유권 증명 설계가 필요하다. 방 UUID만으로 조회를 허용하지 않는다.

## 4. 테이블과 키

### 4.1 환경·운영 설정

기존에 준비한 **환경별 단일 테이블**을 출발점으로 유지한다. 복구 단위·암호화·접근 권한이 데이터 종류별로 달라야 한다면 운영 확정 전에 테이블 분리를 재검토한다. 미확정 운영 조건은 13절에 모았다.

| 설정 | 개발 | 운영 |
|---|---|---|
| 선택 리전 | ap-southeast-2, 시드니 | 동일. 운영 EC2의 프로젝트·리전도 확인 |
| 테이블 | flowcat-chat-dev | flowcat-chat-prod |
| 기본 키 | PK String, SK String | 동일 |
| 용량 모드 | PAY_PER_REQUEST | 동일, 실측 후 검토 |
| GSI / LSI | 우선 없음 | 우선 없음. 아래 조회용 항목 사용 |
| TTL | ttlExpiresAt, epoch 초 Number | 같은 속성, 필요한 항목에만 부여 |
| 삭제 보호·IaC 보존 | 삭제 보호, Retain | 동일 |
| PITR | 개발 기록의 복구 요구에 맞춰 결정 | 활성화 권고. 기간·비용·복구 단위 확정 필요 |
| 암호화 | DynamoDB 기본 저장 암호화·HTTPS | 별도 KMS·감사 요구 여부 확인 |
| Streams·Global Tables | 이번 전환에 도입하지 않음 | 동일, 선택 리전 밖 복제 없음 |

온디맨드는 요청량·저장량에 따른 과금이다. FREE 플랜·개발용이라는 이유로 무과금을 보장하지 않는다. 리소스 생성 전에 AWS Settings에서 유료 플랜 전환 여부·지원 기능·크레딧을 확인한다.

### 4.2 표기

- `u`: 검증한 ASCII username의 소문자 키. 표시·응답용 원래 username은 보존한다.
- `h`: 서버가 계산한 토큰·브라우저 ID의 해시. 원문은 저장하지 않는다.
- `r/p/m`: 서버가 생성한 새 방·참여자·메시지 UUID. 회원 API에 새 UUID를 도입하지 않는다.
- `seq`: 방마다 접수·검증한 메시지 순서의 12자리 0 패딩 값. 재시도는 같은 값·ID를 쓴다.
- `day`: 한국 시간 기준 YYYY-MM-DD. `b`: 식별자 SHA-256으로 구하는 00~15 분산 번호. 16분산은 제안값이며 실측 후 확정한다.
- `time`: 정렬 가능한 고정 폭 epoch 밀리초 문자열. 단위·폭·접두사는 공통 키 생성 모듈에서 관리한다.
- 모든 항목은 entityType, schemaVersion을 갖는다. 필요한 항목에 낙관적 동시성 제어용 version을 둔다.

### 4.3 항목 배치

| 항목 | PK | SK | 주요 속성 / 원본 |
|---|---|---|---|
| 회원·권한·활동 | ACCOUNT#u | PROFILE | username, salt Binary, passwordHash Binary, isAdmin, registeredAt, lastLoginAt, authVersion, passwordVersion, sessionSetVersion |
| 로그인 세션 | SESSION#tokenHash | META | accountKey, username, expiresAt ms, authVersion, ttlExpiresAt s |
| 회원별 세션 역참조 | ACCOUNT#u | SESSION#tokenHash | expiresAt, authVersion, ttlExpiresAt |
| 계정 도감 | ACCOUNT#u | ALBUM | cats 맵, version |
| 게스트 도감 병합 기록 | ACCOUNT#u | IMPORT#digest | digest, importedAt |
| 만남 중복 방지 | ACCOUNT#u | MEET#requestId | createdAt, expiresAt, ttlExpiresAt |
| 출처별 업적 | ACCOUNT#u | ACHIEVEMENT#SOURCE#source | clicks, wins, spins, version |
| 업적 합계·비밀 업적 | ACCOUNT#u | ACHIEVEMENT#TOTALS | clicks, wins, spins, secrets String Set, version |
| 방 | ROOM#r | META | roomId, startedAt, endedAt, status, serverRunId |
| 참여자 | ROOM#r | PARTICIPANT#p | participantId, clientIdHash, nickname. 회원 참조 없음 |
| 메시지 | ROOM#r | MESSAGE#seq#m | messageId, participantId, text, sentAt |
| 관리자용 회원 목록 | MEMBERS#b | ACCOUNT#u | username, accountKey, isAdmin, registeredAt, lastLoginAt, authVersion. salt·해시 제외 |
| 일별·시간대 통계 | METRIC#day#b | COUNTS | rooms, messages, signups, completed, durationMs, participants, hours 24개 |
| 일별 중복 방문 증명 | METRIC#day#b | VISITOR#clientIdHash | 이미 집계한 해시. b는 해시로 결정 |
| 관리자 감사 기록 | LOG#ADMIN | EVENT#time#eventId | createdAt, actor, action, target |
| 브라우저 오류 | LOG#CLIENT | SLOT#slot | sequence, eventId, 수신 시각, 제한된 진단 필드, 선택적 album 상세, TTL |
| 서버 오류 | LOG#SERVER | SLOT#slot | sequence, eventId, createdAt, area, operation, code |
| 로그 순번 | LOG#CLIENT 또는 LOG#SERVER | SEQUENCE | 다음 슬롯 배정용 단조 증가 순번 |
| 오늘의 단어 정답 | DAILY#WORDS | day | word |
| 오늘의 단어 기록 | DAILY#day | PLAY#browserHash | username(없으면 null), startedAt, guessedAt, solvedAt, guesses, version |
| 계정별 기록 역참조 | DAILY#day | ACCOUNT#u | browser. 계정마다 하루에 하나 |
| 게임 랭킹 | RANKING#game | SCORE#account:u 또는 SCORE#browser:hash:이름 | name, member, score, createdAt. 더 높은 점수일 때만 덮어쓴다 |
| 연결·스키마 점검 | SYSTEM | SCHEMA | schemaVersion, migrationId. 인증 정보 없는 probe |

accounts·administrators·account_activity는 PROFILE로 합친다. 도감은 현재 catalog의 12종을 작은 맵으로 묶는다. album_error_details는 해당 오류 항목에 포함해 한 번에 저장한다.

**키 분리 자체가 인가는 아니다.** 서버가 세션·현재 방에서 키를 만들고 타인의 계정·방 키를 요청에서 그대로 받지 않는다. 관리자용 목록·통계·로그는 별도 관리자 인가를 거친다.

GSI 대신 기본 테이블의 역참조·목록·집계 항목을 사용해 강한 읽기를 확보한다. 그만큼 중복 항목의 쓰기·정합성 관리 비용이 든다. GSI를 추가할 때는 최종 일관성·키·projection·과거 backfill·인덱스 ARN 권한을 다시 설계한다.

### 4.4 크기와 증가 범위

| 항목 | 설계와 확인 사항 |
|---|---|
| 회원·세션 | 고정 필드의 작은 항목. Binary와 속성명 포함 실제 크기 측정 |
| 메시지 | 최대 UTF-16 길이 500. 전체 대화를 한 항목에 누적하지 않음 |
| 도감 | 현재 12종. catalog 확장 시 직렬화 크기·상한을 검증 |
| 업적 | source별 항목은 누적. 원본을 TTL로 지워 재업로드를 다시 합산하지 않음 |
| 방문자·통계 | 해시별 별도 마커. 방문자 전체를 한 Set에 넣지 않음 |
| 로그 | 브라우저 5,000개·서버 100개 슬롯으로 개수 제한 |

항목 최대 400KB, Query 한 페이지 최대 1MB를 고려한다. 항목별 실측 크기·트랜잭션 증폭·관리자 조회 fan-out을 측정하기 전에는 운영 비용·성능을 확정하지 않는다.

## 5. 회원·세션·관리자 변경

### 5.1 가입과 로그인

1. ACCOUNT#u / PROFILE에 `attribute_not_exists(PK)` 조건을 건다. 별도 LOGIN 예약 항목 없이 대소문자 중복 가입을 막는다.
2. 가입은 PROFILE·비밀 정보 없는 MEMBERS 항목·가입 통계를 트랜잭션으로 생성한다. 기존 회원의 알 수 없는 날짜는 null로 보존한다.
3. 로그인은 강하게 읽은 salt·해시로 검증한다. 비동기 scrypt 이후 passwordVersion·authVersion 조건을 걸어 비밀번호·권한 변경 전 상태로 세션이 생성되는 경쟁을 막는다.
4. 세션·역참조 생성, 최근 로그인·목록 갱신, 같은 쿠키의 이전 세션·역참조 제거를 원자적으로 처리한다. 이전 세션이 다른 계정 소유면 그 계정의 역참조도 처리한다.
5. 세션 집합 변경마다 sessionSetVersion을 갱신한다. 관리자 집계 중 동시 변경을 감지하는 기준이다.
6. 조건 충돌은 제한된 재조회·재시도를 한다. 아이디 중복과 AWS 권한·네트워크 장애를 같은 409로 처리하지 않는다.

### 5.2 만료·로그아웃·전체 세션 종료

- SESSION과 PROFILE을 강하게 읽어 expiresAt과 authVersion을 확인한다. 읽기 사이 버전 변경은 재검증하며 실제 쓰기에서도 회원 조건을 확인한다.
- 개별 로그아웃은 세션과 역참조를 함께 제거한다. TTL 삭제 여부로 유효성을 판단하지 않는다.
- 전체 세션 종료·비밀번호 변경·CLI 권한 부여/회수는 PROFILE의 authVersion 증가로 기존 세션을 먼저 무효화한다. 수백 개 세션을 한 트랜잭션에서 물리 삭제하지 않는다.
- 비밀번호 변경은 salt·해시·passwordVersion, authVersion, 목록·감사 기록을 같은 트랜잭션으로 처리한다. 일반 회원 세션 종료는 대상이 현재 관리자가 아니라는 조건도 건다.
- 구버전 세션·역참조는 TTL·후속 정리로 삭제한다. 유효 세션 집계는 현재 authVersion과 미만료 항목만 포함한다.
- 성공 후 현재 onSessionsEnded와 같은 메모리 처리를 실행한다. 대상 회원의 대기는 즉시 취소하고 진행 중인 익명 채팅은 유지한다.
- sessionId 검증 중 취소·관리자 변경이 발생하면 늦은 응답으로 재등록하지 않는다. sessionId가 있는 요청의 DB 검증 실패를 익명 요청으로 조용히 낮추지 않는다. 장애 시 안내는 기존 프론트 동작과 맞춘다.

관리자·도감·업적 등 인증된 쓰기는 읽기 시점의 인가만 신뢰하지 않는다. 실제 트랜잭션에서도 호출자 세션의 존재·만료·authVersion과 현재 PROFILE의 권한 조건을 확인한다. 인가 대상과 갱신 대상이 같은 항목이면 ConditionCheck를 별도로 중복 지정하지 않고 해당 Update의 조건에 합친다.

**협의 필요:** 현재 관리자 `{ removed }`는 SQLite에서 물리 삭제한 행 수다. 논리적 무효화에서는 대상 버전의 세션 수로 정의해야 한다. 역참조 페이지 처리·sessionSetVersion 조건으로 동시 변경을 재시도하고, 만료·TTL 정리와 반환 숫자의 의미를 팀과 확정한다. 합의 전에는 완전히 동일한 숫자 계약이라고 표시하지 않는다.

## 6. 도감·업적 동기화

### 6.1 도감

ALBUM 1개를 읽어 기존 entries 배열을 만든다. catalog 인덱스·배열 순서와 owner 검증을 유지한다.

- **load:** 기존 코드와 같은 digest를 계산한다. IMPORT 조건부 생성과 ALBUM version 비교·갱신을 트랜잭션에 넣는다. first는 이른 날짜, count는 합계, 기존 고양이의 unread는 기존 값을 유지한다.
- **meet + requestId:** 계정·요청 ID의 MEET 확보와 ALBUM 변경을 원자적으로 처리한다. 재시도에서는 원래 만남 시각을 재사용한다. 중복 요청은 count를 다시 더하지 않는다.
- MEET는 논리적으로 7일 유효하다. TTL 삭제가 늦어져도 expiresAt 조건으로 만료 항목을 교체할 수 있게 한다.
- ID 없는 구형 meet는 현재처럼 요청마다 합산한다. 서버 내부 재시도는 같은 논리 요청으로 보호하지만, 클라이언트의 별도 요청을 내용만으로 합치지 않는다.
- **read:** 존재하는 고양이의 unread를 false로 바꾼다. 현재 코드처럼 기존 고양이의 읽음 상태를 후속 meet·load로 되돌리지 않는다.
- 초기 ALBUM 생성은 존재하지 않음 조건, 갱신은 version 조건을 쓴다. 다른 탭의 load·meet·read가 덮어써지지 않게 제한된 재조회·재시도를 한다.
- IMPORT는 현재처럼 보존한다. MEET의 7일 TTL을 IMPORT에 적용해 과거 게스트 기록이 재합산되도록 만들지 않는다.

### 6.2 업적

- source·누적값·허용 secret ID·입력 상한은 achievements.mjs를 따른다. 클라이언트 보고 값이며 검증된 게임 전적이라고 표현하지 않는다.
- 출처별 값을 읽고 필드마다 max(기존, 수신값)와 증가분을 계산한다. 출처 version 조건부 변경과 TOTALS 증가분 반영을 원자적으로 처리한다.
- 중복·역순 업로드는 증가분 0이다. 다른 출처는 원자적 증가로 합산한다. 충돌 시 출처를 다시 읽고 증가분을 재계산한다.
- secrets는 중복 없는 String Set으로 합친다. 빈 Set은 저장하지 않는다. 응답은 기존처럼 정렬된 배열이며 secrets만 있는 업로드도 지원한다.
- 합계는 원본 출처 항목에서 재계산·검산할 수 있어야 한다. 합계가 JavaScript 안전 정수 범위를 넘는 경우의 표현·오류 정책은 구현 전 정한다.
- 현재 대화 횟수는 도감의 만남 횟수 합계다. 회원의 채팅방 횟수 필드를 새로 추가하지 않는다.

## 7. 비동기 채팅·타이머·정상 종료

### 7.1 방 생성과 저장 순서

대기열에서 두 소켓을 빼고 메모리 방에 배정하는 구간은 await 없이 확정한다. 중복 대기·배정과 같은 브라우저끼리의 매칭을 차단한다. 세션 조회 등 앞선 await에는 요청 세대 번호를 두고 응답 후 연결·상태·취소 여부를 재검사한다.

현재 실시간 동작을 유지하는 방안은 **메모리 방·시작 시각·타이머·matched를 확정하고 저장 작업을 방별 Promise 대기열에 연결하는 것**이다. 이후 메시지·종료 저장은 방 생성 저장 뒤에 실행한다. DB 왕복 시간을 별도로 더하거나 빼서 120초가 달라지지 않게 한다.

방 META·참여자 2개·관련 통계는 트랜잭션으로 저장한다. 서버가 별명·브라우저 해시·두 참여자 수를 검증한다. 참여자에 회원 정보를 저장하지 않는다. 방 저장 실패 시 이후 저장을 성공했다고 표시하지 않는다.

### 7.2 메시지와 종료 경쟁

1. 현재 소켓·방·상대·만료, trim 후 UTF-16 길이 1~500을 검사한다.
2. 검증된 접수 순서로 seq·UUID를 한 번 부여한다. 두 참가자의 작업을 같은 방별 대기열로 직렬화한다.
3. 실제 저장 직전에도 활성 방·연결·시간을 확인한다. META ACTIVE·발신 참여자 존재 조건, 메시지 Put·통계를 트랜잭션으로 처리한다.
4. 저장 응답 후에도 현재 방·소켓·상대·시간을 확인한 뒤 new_message를 보낸다. 저장 중 끝난 방이나 다른 새 방에 늦은 메시지를 전달하지 않는다.
5. 종료 시 메모리 정리와 partner_left/room_expired는 즉시 처리한다. 종료 저장은 앞선 저장 뒤에 한 번만 실행한다. 저장됐지만 전달되지 못한 메시지가 있을 수 있으므로 DB 저장을 수신 확인으로 간주하지 않는다.

**현재 실패 정책:** 저장에 실패해도 유효한 채팅은 전달한다. 응답 후 방·상대·시간이 유효해야 하며 실패를 성공으로 표시하거나 SQLite에 자동 대체 저장하지 않는다. 이 정책은 모든 메시지의 영구 보존을 보장하지 않는다. 저장 성공을 전송의 필수 조건으로 바꾸려면 별도로 합의한다.

SDK 재시도는 고정 messageId·seq·시각·트랜잭션 토큰을 사용한다. 조건 충돌로 내용·증가분을 다시 계산하면 새 토큰을 쓴다. 클라이언트가 같은 내용을 두 번 보낸 것은 현재처럼 별도 두 메시지다.

### 7.3 시간·게임·서버 종료

- 시간은 현재 conversation.mjs의 CHAT_MS를 기준으로 관리한다. gameSession.mjs·chatClock.mjs의 초대 유예와 게임 중 정지·재개를 유지한다.
- Infinity를 DynamoDB 숫자로 저장하지 않는다. 영속화가 필요하면 clockPaused, 유한한 remainingMs, 재개 후 deadline으로 표현한다. 실제 만료는 서버 메모리 시계가 판단한다.
- 정상 종료 상태는 CLOSED/EXPIRED와 endedAt으로 구분한다. 방·참여자·메시지에 TTL을 넣지 않는다.
- DB의 ACTIVE가 실시간 접속 증명은 아니다. 비정상 종료로 남은 방은 serverRunId로 점검하며, 모르는 종료 시각·시간을 만들어 통계에 넣지 않는다.
- 서버 종료는 새 작업 수락 중단 → 소켓·방 정리 → 미완료 쓰기 대기 → SDK 해제 순서다. 제한 시간 후 남은 실패를 기록한다. io.close 직후 SDK를 먼저 파괴하지 않는다.
- 기존 외래키·트리거의 방 소속·최대 참여자 수·종료 후 메시지 차단을 서버 검증과 조건부 쓰기로 옮긴다.

## 8. 관리자 검색·통계·로그

### 8.1 회원 목록과 세션 수

현재 계약은 부분 문자열 검색, all/admin/member/active 필터, name/recent/joined/sessions 정렬, 숫자 page, count/pages와 20명 페이지다. 이를 Query 한 번으로 지원한다고 가정하지 않는다.

초기 방안은 **MEMBERS 파티션만 Query해 목록을 읽고 서버에서 검색·정렬·페이지를 만드는 것**이다. PROFILE의 해시·salt나 채팅 전체 Scan을 피한다. 유효 세션 수는 계정별 SESSION 역참조를 페이지 처리해 현재 authVersion·만료를 검사한다. 전체 세션 수·active 필터·sessions 정렬은 페이지의 20명만 집계해서는 정확하지 않다.

- 이 방식도 회원 전체 크기에 비례하는 읽기다. 현재 대소문자 미구분 정렬과 null 날짜 순서도 검증한다.
- 여러 Query 사이에 전역 스냅샷은 없다. 동시 가입·로그인 시 일관성 수준·짧은 캐시 허용 여부·무효화 조건을 협의한다.
- 기본 5초 갱신까지 고려해 최대 회원·세션 수·동시 관리자·읽기 예산·응답 시간 상한을 측정한다.
- 규모를 넘으면 cursor·prefix 검색 등 계약 변경 또는 별도 조회 저장소를 먼저 협의한다. 일부 결과를 완전한 count/pages로 반환하지 않는다.
- 저장된 세션 수 카운터만으로 시간 만료를 판단하지 않는다.

### 8.2 한국 시간 통계

- UTC+9 자정을 기준으로 COUNTS를 나누고 최근 7·14·30일 값을 합친다. 30일 × 16분산의 480키는 BatchGet 요청을 나누고 UnprocessedKeys를 제한된 backoff로 재시도한다.
- 가입은 가입일, 방 수·시간대는 방 시작일, 메시지는 sentAt 날짜로 집계한다.
- 완료 방 수·durationMs는 **방 시작일**에 종료 시 한 번 반영한다. 현재 SQL도 그날 시작한 방의 실제 ended_at-started_at을 더한다. 게임으로 늘어난 시간을 120초로 자르지 않는다.
- participants는 그날 시작한 방의 브라우저 해시 중복 제거 수다. VISITOR 마커를 조건부 생성하고 신규 해시만 증가시킨다. 중복 조건 충돌 시 재조회해 신규 마커만 다시 구성한다.
- 원본 생성·종료와 통계는 트랜잭션으로 묶는다. 같은 COUNTS 키에 여러 증가분이 있으면 한 Update로 합친다. 트랜잭션에서 같은 항목을 두 번 지정하지 않는다.
- 고정 ID·조건부 생성·종료 조건과 트랜잭션 토큰으로 SDK 재시도의 통계 중복을 막는다.
- online·waiting·현재 rooms·games·uptime은 현재 프로세스에서 얻는다. 과거 DynamoDB 기록을 실시간 접속자로 사용하지 않는다.

### 8.3 오류·감사 기록

TTL만으로 개수 제한을 구현하지 않는다. 기존 최대 개수를 유지하는 안은 브라우저 5,000개·서버 100개의 **고정 슬롯**이다.

1. 종류별 SEQUENCE를 원자적으로 증가시켜 순번을 받고 sequence % 최대개수 슬롯에 쓴다.
2. 기존 sequence보다 큰 쓰기만 허용해 지연된 옛 요청이 최신 오류를 덮어쓰지 못하게 한다. 같은 재시도는 원래 eventId·sequence를 사용하며, 같은 eventId·sequence가 이미 있으면 이전 쓰기 성공으로 판정한다.
3. 배정 후 저장 실패는 빈 순번을 만들 수 있다. 이를 성공으로 숨기지 않고 503 또는 미저장 버퍼에 반영한다. 로그 쓰기 실패를 무한 재귀 기록하지 않는다.
4. 슬롯을 페이지 처리해 읽고 sequence로 정렬한다. 브라우저는 7일 이내에서 최신 100개와 최근 24시간 kind별 집계를 만든다. album 상세는 같은 항목에 담는다.

브라우저의 허용 필드·JSON 512바이트·분당 120건을 유지한다. 오류 본문·스택·계정·토큰·전체 URL을 추가 수집하지 않는다. 서버는 안전한 코드와 operation/area만 남기며 최대 100건 메모리 버퍼·재시도 상태를 유지한다.

감사 기록은 action·actor·target·시각을 보존하고 최신 50개를 Query한다. 아직 정하지 않은 보존 기간을 임의 TTL로 만들지 않는다. 공통 로그 PK·집계 항목의 실제 처리량·충돌률도 측정한다.

### 8.4 Readiness와 DB 크기

healthz는 캐시된 성공·DescribeTable만으로 정상 판정하지 않는다. SYSTEM 항목의 실제 읽기·스키마 버전·저장 모듈 상태를 확인하고 장애 시 503을 반환한다. 읽기 probe만으로 쓰기 권한도 검증됐다고 표시하지 않는다.

health.mjs의 SQLite PRAGMA·db 핸들은 교체 대상이다. TableSizeBytes는 갱신 지연이 있는 테이블 전체 값이며 EC2 파일 크기와 다르다. 기존 dbBytes의 의미·갱신 시각·미수집 상태 표현을 관리자 화면 계약과 함께 정한다. AWS 저장 크기·요청 통계와 프로세스 메모리·미저장 오류 수를 구분한다.

## 9. TTL·보존·쓰기 공통 규칙

| 항목 | 논리적 유효 기간·보존 |
|---|---|
| 회원·도감·업적 원본·IMPORT | 현재처럼 보존, 임의 TTL 없음 |
| 세션·역참조 | 현재 로그인 후 7일. 취소·버전 변경은 즉시 무효 |
| MEET | 생성 후 7일 |
| 방·참여자·메시지 | 종료 후 보존, 채팅 제한 시간과 TTL 분리 |
| 브라우저 오류 | 7일, 최대 5,000슬롯. TTL은 물리 정리 보조 |
| 서버 오류 | 최대 100슬롯, 시간 TTL 새로 추가하지 않음 |
| 관리자 감사·통계·VISITOR | 우선 보존, 장기 정리 정책은 운영 전 협의 |

- 시각은 기본 epoch 밀리초 Number다. TTL만 `Math.ceil(expiresAt / 1000)`인 epoch 초 Number를 쓴다. 속성 이름도 ttlExpiresAt으로 통일한다.
- TTL 삭제는 늦어질 수 있다. 만료·버전은 서버에서 검사한다. 유효성·개수 제한을 TTL 삭제에 의존하지 않는다.
- 신규 Put은 attribute_not_exists, 기존 Update는 attribute_exists와 필요한 version/status 조건을 건다. 초기 생성 외의 자동 upsert를 막는다.
- 여러 항목의 원자적 변경은 TransactWriteItems, 한 항목은 조건부 Put/Update로 처리한다. BatchWriteItem은 원자적 트랜잭션이 아니다.
- 트랜잭션은 서로 다른 최대 100항목·4MB다. 전체 세션 삭제·전체 이전을 한 번에 넣지 않는다.
- ClientRequestToken의 중복 방지는 10분 유효하다. 영구 중복 방지는 요청 ID·digest·source·messageId의 데이터 조건으로 처리한다. 같은 토큰에 다른 요청 내용을 넣지 않는다.

## 10. EC2 연결·권한과 템플릿

### 10.1 인증·네트워크

- 운영 EC2의 instance ID·프로젝트·리전·현재 역할을 확인한다. 로컬 로그인 프로젝트가 운영 EC2와 같다고 추정하지 않는다.
- 기존 역할·instance profile의 다른 서비스 권한을 확인하고 필요한 테이블 권한을 추가하는 방향을 검토한다. 기존 프로필을 무작정 교체하지 않는다.
- EC2는 AWS SDK 기본 자격 증명 탐색으로 역할의 임시 자격 증명을 사용한다. 개인 프로필·장기 키를 복사해 운영하지 않는다.
- 로컬 Windows는 flowcat 프로필을 사용한다. WSL은 Windows의 설정·캐시를 자동 공유한다고 가정하지 않고 해당 실행 환경에서 인증을 검증한다.
- SDK 클라이언트는 재사용하고 연결·요청 타임아웃, 제한된 재시도, 전체 작업 시간 상한을 설정한다.
- EC2의 HTTPS 경로를 확인한다. private subnet은 NAT 또는 같은 리전 DynamoDB gateway endpoint·라우팅·endpoint policy를 점검한다. 브라우저에 DB 권한을 배포하지 않는다.

다음은 **후속 어댑터의 설정안**이다. DB_DRIVER는 아직 구현되지 않았으므로 현재 서버에 값만 추가해도 전환되지 않는다.

~~~dotenv
# 전환 후 로컬 개발 예시
DB_DRIVER=dynamodb
AWS_REGION=ap-southeast-2
DYNAMODB_TABLE_NAME=flowcat-chat-dev
AWS_PROFILE=flowcat
~~~

~~~dotenv
# 전환 후 운영 EC2: 프로필 대신 인스턴스 역할
DB_DRIVER=dynamodb
AWS_REGION=ap-southeast-2
DYNAMODB_TABLE_NAME=flowcat-chat-prod
~~~

기존 SQLite 개발·테스트는 명시적인 sqlite 드라이버·DB_PATH를 쓰도록 분리한다. 잘못된 리전·테이블·권한으로 초기화가 실패해도 SQLite로 자동 대체하지 않는다. ENV 로딩·드라이버 선택도 구현·배포 항목이다.

### 10.2 런타임 최소 권한의 출발안

실제 구현의 API 호출과 대조해 불필요한 권한을 제거한다. YOUR_PROJECT_ACCOUNT_ID는 실제 대상 프로젝트의 계정 ID로 바꾼다.

~~~json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": [
      "dynamodb:DescribeTable",
      "dynamodb:GetItem",
      "dynamodb:BatchGetItem",
      "dynamodb:PutItem",
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
      "dynamodb:Query",
      "dynamodb:ConditionCheckItem"
    ],
    "Resource": "arn:aws:dynamodb:ap-southeast-2:YOUR_PROJECT_ACCOUNT_ID:table/flowcat-chat-prod"
  }]
}
~~~

개발 역할은 dev ARN을 사용한다. 테이블 생성·삭제·전체 Scan·모든 테이블 권한은 일반 서버 역할에 넣지 않는다. 트랜잭션 IAM은 내부 Put/Update/Delete/Get/ConditionCheck 작업으로 정한다. 이전·배포·백업 설정은 운영 작업 권한과 분리한다. GSI 추가 시 필요한 index ARN도 추가한다.

### 10.3 템플릿의 현재 범위

[table.cloudformation.json](./db/dynamodb/table.cloudformation.json)은 이름·PK/SK·온디맨드·TTL 속성·삭제 보호·Retain만 정의한다. 조회용 항목·중복 방지·조건부 쓰기는 애플리케이션 구현 사항이다.

**2027-01-01 개발 테이블 생성 결과:** 시드니에 flowcat-chat-dev를 DynamoDB API로 직접 생성했다. DescribeTable로 ACTIVE, PK/SK 문자열, PAY_PER_REQUEST, 삭제 보호 활성화를 확인했고, DescribeTimeToLive로 ttlExpiresAt의 ENABLED 상태를 확인했다. EC2 IAM 역할과 실제 연결 검증은 10.4~10.5절에 기록했다. 운영 애플리케이션의 저장소 전환·데이터 이전은 아직 수행하지 않았다.

이 개발 테이블은 CloudFormation 스택에 등록되지 않았다. 아래 deploy 명령을 같은 이름으로 그대로 실행하면 기존 테이블과 충돌할 수 있다. 향후 CloudFormation 관리가 필요하면 리소스 가져오기와 소유권·설정 검증을 먼저 진행한다. 템플릿의 Retain은 스택 관리 정책이며, 직접 생성한 테이블에 해당 정책이 적용됐다고 간주하지 않는다.

PITR·보존 기간, EC2 정책, SYSTEM 초기 항목, 관측·요금 설정은 후속 템플릿/운영 절차에 반영한다. 삭제 보호·Retain은 잘못된 갱신을 복구하는 백업을 대신하지 않는다. PITR은 같은 리전의 새 테이블로 복원하고 권한·설정·IaC 관리도 다시 확인한다.

아래는 **Windows PowerShell, 프로젝트 루트 기준 참고 명령**이다. 이번 문서 작업에서 실행하지 않는다.

~~~powershell
# 템플릿 검증
aws cloudformation validate-template --template-body file://server/db/dynamodb/table.cloudformation.json --region ap-southeast-2 --profile flowcat

# 최초 생성 참고용. 현재 dev 테이블은 이미 존재하므로 그대로 실행하지 않음
# 실제 리소스 생성은 비용이 발생할 수 있음
aws cloudformation deploy --template-file server/db/dynamodb/table.cloudformation.json --stack-name flowcat-dynamodb-dev --parameter-overrides Environment=dev --region ap-southeast-2 --profile flowcat

# 생성 후 확인
aws dynamodb describe-table --table-name flowcat-chat-dev --region ap-southeast-2 --profile flowcat
aws dynamodb describe-time-to-live --table-name flowcat-chat-dev --region ap-southeast-2 --profile flowcat
aws dynamodb describe-continuous-backups --table-name flowcat-chat-dev --region ap-southeast-2 --profile flowcat
~~~

기능·권한이 부족하면 플랜·지원 서비스·제한을 확인한다. 새 AWS 경험의 제한을 피하려고 다른 리전에 리소스를 만들거나 상위 권한을 무작정 부여하지 않는다.

### 10.4 개발 테이블용 EC2 IAM 설정 결과

2027-01-01 시드니의 실행 중인 EC2 firecamp에 전용 역할·인스턴스 프로필 flowcat-firecamp-dynamodb-dev를 생성·연결했다. 기존 인스턴스 프로필은 없었다. EC2 조회와 연결 조회에서 associated를 확인했다.

- 신뢰 정책은 ec2.amazonaws.com의 sts:AssumeRole이다. 팀원의 로그인 역할을 변경한 것이 아니라 EC2 서비스용 역할을 만든 것이다.
- 인라인 정책 FlowcatDynamoDBDevAccess는 10.2절의 8개 작업을 flowcat-chat-dev ARN 하나에만 허용한다. 연결된 관리형 정책은 없다.
- IAM 시뮬레이션에서 aws:RequestedRegion=ap-southeast-2를 지정해 개발 테이블의 8개 작업 허용, prod 테이블 접근·CreateTable·DeleteTable·Scan 거부를 확인했다. 리전 조건을 생략한 시뮬레이션의 거부와 실제 정책 오류를 구분한다.
- 역할·프로필·정책·연결의 확인과 실제 EC2 실행 환경에서의 DynamoDB 읽기·쓰기는 별도 검증이다. EC2 내부의 자격 증명 사용·연결 검증은 10.5절에서 완료했다. 서버의 저장소는 계속 SQLite다.

실제 인스턴스 ID·ARN·연결 ID·정책과 검증·변경/정리 안내는 로컬 [설정 보고서](./data/aws-ec2-dynamodb-setup.json)에 기록했다. 이 파일은 server/data 아래의 Git 제외 파일이다. 저장소를 새로 받은 환경에는 없으며, 자격 증명·비밀 키는 포함하지 않는다. 이 보고서 링크는 해당 개발 환경의 운영 기록용이다.

### 10.5 EC2 내부 DynamoDB 원격 점검 결과

2027-01-01 승인된 AWS-RunShellScript 버전 1을 firecamp 한 대에 실행해 연결 검증을 완료했다. SSM 실행 상태 Success, 종료 코드 0이며 실제 점검에 사용된 Node.js는 v24.24.0, AWS SDK는 3.1200.0이다. 다른 환경의 API 호출 결과를 EC2 내부 실행으로 간주하지 않았다.

| 검증 | 결과 |
|---|---|
| 자격 증명 출처 | EC2 인스턴스 메타데이터의 flowcat-firecamp-dynamodb-dev 역할을 사용, STS로 대상 프로젝트·역할 확인 |
| 대상 테이블 | 시드니 flowcat-chat-dev, ACTIVE와 PK/SK 문자열 확인 |
| 저장 | UUID 기반 SMOKE 키에 조건부 Put 성공 |
| 조회 | ConsistentRead=true로 payload·생성 시각·실행 ID 일치 확인 |
| 삭제 | 같은 실행 ID·SMOKE_TEST 소유 조건으로 Delete 성공 |
| 정리 | 강한 재조회에서 항목 없음 확인, cleanupVerified=true |

[점검 코드](./db/dynamodb/smoke-test.mjs)는 실패 시에도 본인 테스트 항목의 정리를 시도하고 자격 증명·일반 데이터·예외 원문을 출력하지 않는다. 테스트 항목에는 정리 실패에 대비한 1시간 TTL을 넣었지만, 이번 검증에서는 명시적 삭제와 삭제 확인이 모두 성공했다.

SDK는 운영 앱과 별도의 임시 폴더에 설치하고 종료 시 정리하도록 실행했다. 운영 앱의 의존성·설정·SQLite 데이터·프로세스는 전환하지 않았다. 이 결과는 인스턴스 역할·네트워크·개발 테이블 작업의 검증이며, 운영 앱의 기본 자격 증명 탐색이나 prod 테이블 저장 전환까지 검증한 것은 아니다.

실제 명령 ID·승인한 실행 계획·출력 증거는 Git 제외 [로컬 검증 보고서](./data/aws-ec2-dynamodb-smoke-result.json)에 보관한다. 저장소를 새로 받은 환경에는 없는 개발 환경의 운영 기록이다. 전체 4단계 중 3단계가 완료됐으며 다음은 저장 계층 구현·운영 데이터 이전·전환이다.

## 11. SQLite 이전·운영 전환·복구

### 11.1 원본과 일관된 백업

1. EC2의 실행 커밋·Node 버전·실제 DB_PATH·전체 테이블·행 수·파일 크기·WAL·디스크 여유를 읽기 전용으로 확인한다. 로컬 파일을 운영 데이터로 취급하지 않는다.
2. 운영 스키마를 현재 코드와 비교하고 NOCASE 충돌·고아 참조·잘못된 값을 검사한다. 아이디·권한을 조용히 바꾸지 않는다.
3. SQLite backup API 또는 .backup으로 일관된 스냅샷을 만든다. 실행 중 WAL 본체 파일 하나만 복사하지 않는다. 별도 위치에 보관하고 integrity_check·foreign_key_check를 확인한다.
4. 백업·중간 파일에는 비밀번호 해시·세션·대화가 있으므로 제한된 경로에 보관하고 Git·문서·콘솔에 본문을 출력하지 않는다.
5. migrationId·원본 checksum·행 수·기준 시각을 비공개 manifest에 기록한다. 이전 프로그램은 원본을 readOnly로 열고 스키마 초기화 코드를 실행하지 않는다.

### 11.2 변환 규칙

| 원본 | 대상·검증 |
|---|---|
| accounts·administrators·account_activity | PROFILE로 합치고 표시 아이디·Binary salt/해시·권한·알려진 날짜 보존, 내부 버전 초기화 |
| sessions | 기본 권고는 전환 시 재로그인. 쿠키 유지가 필요하면 미만료 해시·시각을 세션/역참조로 옮겨 authVersion 일치 검증 |
| cat_album | catalog 인덱스별 맵으로 first_met·encounters·unread 보존 |
| album_imports·album_encounters | digest 보존, 논리적 미만료 만남 요청 ID·시각·TTL 이전 |
| achievement_counts·achievement_secrets | 원본 출처·최댓값·secrets 보존, TOTALS 한 번 재계산 |
| rooms·participants·messages | 원본 숫자 ID와 migrationId의 결정적 매핑, 참조·방별 메시지 순서 보존 |
| 종료되지 않은 과거 방 | endedAt null과 출처 보존, INTERRUPTED로 분류. 모르는 시각·duration을 만들지 않음 |
| admin_events | actor·target·action·시각 보존, 원본 순번을 결정적 이벤트 ID로 사용 |
| client_errors·album_error_details | 한 오류로 결합, 최근 7일·최대 5,000개 슬롯, 원본 순번으로 SEQUENCE 초기화 |
| server_events | 최신 최대 100개 슬롯과 SEQUENCE 초기화 |
| MEMBERS·METRIC·VISITOR·SYSTEM | 원본에서 재구성한 조회·집계·스키마 항목 |

재로그인·보존·운영 백업 설정은 전환 전에 확정할 결정 사항이다. 문서 작성만으로 정책을 실행하지 않는다.

이전 키는 결정적으로 만들고 이미 있으면 provenance·내용의 일치를 검사한다. 다른 기존 데이터를 덮어쓰지 않는다. 원자적 그룹은 트랜잭션 한도에 맞춰 나눈다. BatchWrite 초기 적재를 쓸 경우 대상 격리·중복 처리·UnprocessedItems 재시도를 별도로 명시한다.

서비스의 가입·로그인·도감·메시지 핸들러를 재생하지 않는다. 새 salt·시각·횟수가 생길 수 있다. 조회용 합계·통계는 적재 원본에서 재계산하고 재실행 시 다시 ADD하지 않는다.

### 11.3 유지보수 전환

1. 개발 테이블에서 어댑터·이전·검증·복구를 연습하고 운영 테이블을 별도로 준비한다.
2. 신규 매칭을 중단하고 기존 방을 제한 시간 동안 정리한다. 현재 배포 drain은 매칭용이므로 **가입·로그인·도감·업적·관리자·진단 수집 등 다른 DB 쓰기도 중단**한다.
3. 최종 스냅샷·checksum·시각을 고정하고 쓰기 중단 상태에서 이전한다.
4. 데이터·참조·도감·업적·통계·권한을 검산한다. TTL 항목은 같은 기준 시각의 논리적 유효 집합끼리 비교한다.
5. EC2 역할·리전·prod 테이블을 확인하고 새 드라이버로 서버를 시작한다. SQLite fallback을 허용하지 않는다.
6. readiness, 가입·로그인·도감·업적·관리자·대기 취소·두 클라이언트 채팅·종료 후 보존을 검증한 뒤 쓰기를 재개한다.
7. 원본 SQLite·백업·manifest를 승인된 기간 보존하고 전환 후 오류·지연·비용을 관측한다.

무중단 이중 쓰기는 이번 기본안에 넣지 않는다. SQLite와 DynamoDB를 하나의 원자적 트랜잭션으로 묶을 수 없으므로, 필요하면 변경 로그·재처리·일관성 검증을 포함해 별도 설계한다.

### 11.4 롤백

- 쓰기 재개 전에는 원본 SQLite·기존 설정으로 복귀할 수 있다.
- **DynamoDB에서 새 쓰기를 받은 후에는 드라이버만 되돌리지 않는다.** 쓰기를 멈추고 이후 회원·도감·업적·대화·권한 변경을 반영하거나 DynamoDB를 복구한다. 그렇지 않으면 새 기록이 누락된다.
- 비밀번호 변경·권한 회수·세션 취소가 되돌아가지 않게 검증하고 필요하면 재로그인·세션 무효화를 수행한다.
- 새 테이블 복구 후 이름·권한·TTL·백업·설정·IaC 관리까지 점검한다.

## 12. 후속 구현과 테스트

각 단계에서 목적·개념·설계 이유·코드·테스트·예외를 설명한다.

| 단계 | 구현·확인 | 완료 기준 |
|---|---|---|
| 1 | 문서·미확정 조건 검토 | 현재 계약·익명성·원본·비용 입력 확인 |
| 2 | 개발 테이블·probe·인증 | 정확한 리전·키·권한의 실제 읽기·쓰기 |
| 3 | 저장 인터페이스·드라이버 선택 | 업무 코드의 동기 SQLite 핸들 의존 해소 |
| 4 | 회원·세션·권한·감사 | HTTP·해시·관리자 대기 취소 계약 통과 |
| 5 | 도감·업적 | 다중 탭·중복·역순·타임아웃 재시도 통과 |
| 6 | 채팅·통계·종료 | 순서·종료 경쟁·저장 실패·미완료 쓰기 처리 |
| 7 | 관리자·로그·health | 검색·페이지·집계·보관 상한·장애 응답 |
| 8 | 이전 도구·리허설 | 원본 보존·재실행·검산·복구 |
| 9 | 운영 전환 | 유지보수·prod 검증 후 쓰기 재개 |

app.mjs, auth.mjs, album.mjs, achievements.mjs, admin.mjs, health.mjs, clientErrors.mjs, handlers/queue.mjs, handlers/chat.mjs, services/rooms.mjs, index.mjs와 테스트에 비동기 저장 경로를 구현했다. db/admin.mjs CLI도 같은 DynamoDB 모듈을 사용한다. 기존 SQLite 저장 구현은 유지한다.

SDK 3.1200.0을 server/package.json·package-lock.json에 고정했다. repository는 server/db/dynamodb 아래에 분리했다. 배포 시 npm ci에 더해 npm ci --prefix server --omit=dev가 필요하며 공용 배포 파일 수정은 담당자 승인 후 반영한다.

아래는 검증할 계약 목록이다. 실제 실행한 범위는 14절의 테스트 기록과 구분한다. AWS 통합 테스트는 개발 테이블의 TEST#UUID# 네임스페이스만 사용하고 자신이 쓴 키를 정리한다.

| 검증 | 기대 결과 |
|---|---|
| 가입·로그인 입력 | 현재 username/password·길이·NOCASE·공백·표시값 일치 |
| 동시 중복 가입 | 한 번만 201, 나머지 409. 목록·가입 통계 중복 없음 |
| 기존 비밀번호·로그인 경쟁 | Binary 보존, 옛 버전 계산으로 새 세션 생성 불가 |
| 만료·취소·권한 | TTL 잔존과 무관하게 인증·관리자·대기 거절 |
| 100개 초과 세션 종료 | 논리적 전체 취소·대기 해제, 익명 채팅 유지 |
| 도감·업적 | 중복·역순·다중 탭·동시 출처에서 합계·읽음·기간 일치 |
| 방 저장 중 퇴장 | 상태 누수 없음, 방 저장보다 종료·메시지가 먼저 저장되지 않음 |
| 메시지 저장 중 만료 | 늦은 전달·다른 방 유출 없음 |
| 메시지 재시도 | 같은 논리 작업의 ID·순번·통계 중복 없음 |
| 게임·타이머 | 초대 유예·정지·재개 유지, Infinity 미저장 |
| 채팅 저장 장애 | 유효한 방에만 현재 실패 정책 적용, 저장 성공과 구분 |
| 날짜·통계 | 한국 자정·시작일 완료 집계·일별 방문자 중복 제거 |
| 관리자 목록 | 부분 검색·필터·정렬·20명 페이지·정확한 대상 세션 집계 |
| 페이지·부분 실패 | Query 1MB·UnprocessedKeys·제한 시간 처리, 누락 숨김 없음 |
| 로그·health | 5,000/100 슬롯·7일/24시간·지연 덮어쓰기·재귀 오류 방지 |
| 정상 종료 | 미완료 쓰기 처리 후 SDK 해제 |
| 이전·재실행·복구 | 건수·Binary·참조·합계·권한 일치, 새 변경 유실·취소 복원 없음 |

조건 충돌·throttling·IAM 거부·자격 증명 만료·네트워크 타임아웃을 구분한다. 모든 Promise rejection을 처리하고 재시도 횟수·전체 시간 상한을 둔다. AWS 예외 원문 전체 대신 안전한 코드·operation·필요한 requestId를 기록한다.

## 13. 운영 전 결정 사항과 비용

- 운영 EC2의 instance ID·프로젝트·리전·역할, 실제 DB 스키마·규모.
- 재로그인 여부, removed의 의미, dbBytes 표현, 관리자 목록의 일관성·허용 읽기 예산.
- 데이터 종류별 복구 단위·PITR 기간·장기 보존·삭제·추가 KMS·감사 요구. 차이가 있으면 단일 테이블 경계 재검토.
- 초당 가입·로그인·세션·매칭·메시지·도감·업적·진단 수, 활성 사용자, 실제 항목 크기·보존량, 관리자 5초 갱신 수, 충돌·재시도율.
- 온디맨드 읽기·쓰기·트랜잭션·조회용 복제·통계·저장·PITR·네트워크·관측을 포함한 시드니 월 예상액.

실측 입력이 없으므로 금액이나 무료 여부를 단정하지 않는다. 현재 설계는 강한 읽기·원자적 집계를 위해 복제 쓰기·관리자 조회 비용이 늘어나는 trade-off가 있다. 비용·규모를 초과하면 계약과 조회 방식을 다시 논의한다. 이 문서는 운영 미확정 조건·AWS 검증이 남은 설계안이며 최종 배포 승인 문서가 아니다.

## 14. 구현 파일·실행·검증 기록

### 14.1 저장소 구성과 작동 원리

| 파일 | 기능·설계 이유 |
|---|---|
| db/accounts.mjs | 기존 SQL과 비동기 DynamoDB 인증 저장소의 공통 호출 지점 |
| db/dynamodb/model.mjs | SDK 없이 사용하는 결정적 키·시각·샤드·디렉터리 형식 |
| db/dynamodb/client.mjs | SDK v3, 강한 읽기·페이지 조회·부분 재시도·트랜잭션·세션 쓰기 조건 |
| db/dynamodb/accounts.mjs | NOCASE 가입, Binary scrypt 해시, 세션/역참조, 권한·비밀번호 버전과 감사 기록 |
| db/dynamodb/progress.mjs | 도감 CAS 버전·영구 병합 마커·7일 만남 마커, 출처별 최댓값과 업적 합계 |
| db/dynamodb/admin.mjs | 16개 회원 디렉터리·통계 샤드, 15초 통계 캐시, 상한이 있는 오류 슬롯 |
| db/dynamodb/store.mjs | 테이블·스키마 시작 검증, 방·참여자·메시지 저장, pending 쓰기 종료 처리 |
| db/dynamodb/migrate.mjs | SQLite 일관된 백업·변환 계획·중단 후 재개·전수 대조 |
| ops/inspect-production.py | 승인 후 EC2의 운영 경로·규모·서비스 관리 방식 사전 조사 |

상태와 영구 저장을 분리한다. 방의 메모리 상태는 즉시 바꾸고 영구 저장은 방별 Promise로 직렬화한다. 저장 대기 중 퇴장하거나 시간이 끝나면 뒤늦은 메시지를 전송하지 않는다. 저장 실패 시 기존 정책대로 유효한 방에만 실시간 전달을 계속한다.

계정의 authVersion을 올리면 물리적 세션 삭제나 TTL 처리를 기다리지 않고 이전 버전의 모든 세션을 거절한다. removed는 이전 버전의 세션 참조 수이며 물리적 삭제 완료 건수를 뜻하지 않는다. 로그인·도감·업적·관리자 쓰기는 해당 세션의 유효 조건을 트랜잭션에서 확인한다. 관리자 취소가 대기 등록의 비동기 조회와 겹치는 경우도 서버의 취소 버전을 확인해 재인증한다.

관리자 목록은 현재 최대 5,000명 조회 예산으로 전체 결과를 계산한다. 16개 디렉터리·세션 조회는 여러 시점의 강한 읽기이므로 목록 전체가 단일 스냅샷은 아니다. 예산 초과나 부분 조회 실패는 503으로 응답하며 임의로 잘린 총계를 성공 응답으로 보내지 않는다. DynamoDB의 health 응답은 dbBytes=null, storageType=dynamodb이며 관리자 화면도 파일 크기 0 MiB로 표시하지 않는다.

### 14.2 설치와 설정

프로젝트 루트의 WSL Bash, Node.js 22.16 이상인 22.x 또는 24 이상을 기준으로 한다. 이전 도구가 사용하는 SQLite backup API는 [Node.js 22.16부터 제공](https://nodejs.org/download/release/v22.16.0/docs/api/sqlite.html#sqlitebackupsource-db-destination-options)되므로 서버 패키지의 지원 버전도 이에 맞춘다.

```bash
npm ci
npm ci --prefix server --ignore-scripts --no-audit --no-fund
```

server/.env 예시는 [.env.example](./.env.example)이다. DB_DRIVER 기본값은 sqlite다. DynamoDB에서는 AWS_REGION=ap-southeast-2와 DYNAMODB_TABLE_NAME을 함께 지정한다. 인스턴스에서는 기본 자격 증명 탐색이 EC2 역할을 사용하도록 정적 키·개인 AWS_PROFILE을 두지 않는다. 테스트용 namespace/initialize 옵션은 HTTP·소켓이나 운영 환경변수로 노출하지 않는다.

**새 테이블에 설정만 바꾸면 서버가 시작되지 않는다.** 아래 이전·검증으로 SYSTEM/SCHEMA 마커가 생성된 후에 node server/index.mjs를 실행한다. 설정 오류·권한 거부·지원하지 않는 schemaVersion에 SQLite fallback은 없다.

### 14.3 백업·이전 명령

아래 절대 경로·기준 시각·checksum은 예시 자리표시자다. 운영 조사 결과와 승인한 유지보수 계획으로 확정한다. 운영 서비스 쓰기를 멈춘 최종 백업에만 적용한다.

```bash
# 원본을 수정하지 않는 일관된 SQLite 백업. 목적지는 존재하지 않는 새 파일이어야 한다.
node server/db/dynamodb/migrate.mjs \
  --backup-source /absolute/path/campfire.sqlite \
  --backup-to /absolute/private/final.sqlite

# 같은 기준 시각을 적재·재개·검증에 계속 사용한다. 세션 유지가 필요하면 모두에 --preserve-sessions 추가.
node server/db/dynamodb/migrate.mjs \
  --source /absolute/private/final.sqlite --reference-time EPOCH_MILLISECONDS

# 드라이런 결과의 SHA256을 그대로 확인한다. STS로 프로젝트도 확인한다.
node server/db/dynamodb/migrate.mjs \
  --source /absolute/private/final.sqlite --reference-time EPOCH_MILLISECONDS \
  --apply --table flowcat-chat-prod --expected-account 489501678434 \
  --confirm-source-sha256 SHA256_FROM_DRY_RUN

node server/db/dynamodb/migrate.mjs \
  --source /absolute/private/final.sqlite --reference-time EPOCH_MILLISECONDS \
  --verify --table flowcat-chat-prod --expected-account 489501678434
```

기본값은 기존 로그인 세션을 옮기지 않는 재로그인 방식이다. --preserve-sessions를 선택하면 기준 시각에 미만료인 토큰 해시·만료 시각·역참조를 함께 보존한다. 평문 토큰·비밀번호를 출력하지 않는다. 원본 16개 테이블·컬럼이 다르거나 새로운 업적, 지원하지 않는 해시·도감 값이 있으면 데이터를 조용히 버리지 않고 중단한다.

다른 checksum·기준 시각·세션 정책으로 재개할 수 없다. 적재를 마친 뒤 운영 쓰기가 발생한 대상에 이전 도구를 다시 적용하면 비교가 실패하므로, 서비스와 동시에 재실행하지 않는다. expired TTL 항목이 검증 전에 삭제된 경우만 예외로 인정한다. 전체 대조 후에만 완료 마커를 기록한다.

### 14.4 테스트 방법과 실제 결과

```bash
# 기본 테스트: AWS 요청 없음. SDK가 없는 기존 SQLite CI에서도 실행 가능.
node --test server/test/*.test.mjs

# 로컬 flowcat 프로필을 사용하는 실제 개발 테이블 테스트
# Windows 로그인 캐시를 WSL에서 쓴다면 AWS_CONFIG_FILE과
# AWS_LOGIN_CACHE_DIRECTORY도 Windows .aws 경로의 WSL 표현으로 지정한다.
AWS_PROFILE=flowcat DYNAMODB_INTEGRATION=1 \
  node --test server/test/dynamodb.integration.test.mjs
```

2027-01-01, Node.js 22.24.0 / SDK 3.1200.0 검증 결과:

- 기본 테스트 132개 통과, 실제 AWS 전용 2개는 기본 실행에서 제외. 지연된 로그의 슬롯 충돌·중복 재시도 검사 포함. 빌드 npm run build 통과.
- 실제 AWS 저장소 통합 테스트 1개 통과: 동시 대소문자 가입, 기존 로그인 형식, 중복 도감·역순 업적, 관리자 취소와 대기 등록 경쟁, TTL 잔존 만료, 비밀번호 변경과 이전 세션 차단, 메시지 격리·저장 중 퇴장, 저장 장애 시 전달 지속, 통계·health.
- 실제 AWS 이전 리허설 1개 통과: 가상 SQLite의 모든 대상 항목 대조, 같은 입력 재실행 시 추가 적재 0건, 다른 이전 거절, 대상 불일치 탐지, 기존 Binary 비밀번호·세션 로그인, 도감·통계, 스냅샷 바이트 보존.
- 개발용 flowcat-chat-dev의 TEST#UUID# 키만 사용하고 테스트가 기록한 키를 종료 시 삭제했다. 실제 운영 데이터는 사용하지 않았다.

이 결과가 운영 전환 완료를 뜻하지 않는다. 운영 DB의 스키마·규모, 최종 백업·권한·prod 적재·실제 배포는 [CUTOVER.md](./ops/CUTOVER.md)의 남은 절차다.

## 참고 자료

- [관계형 데이터베이스에서 DynamoDB로 이전](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/migration-guide.html)
- [트랜잭션과 IAM](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis-iam.html)
- [TransactWriteItems·ClientRequestToken](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_TransactWriteItems.html)
- [TTL 형식과 지연 삭제](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html)
- [읽기 일관성](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html)
- [EC2 역할로 Node.js 자격 증명 로딩](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/loading-node-credentials-iam.html)
- [CloudFormation DynamoDB Table](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-dynamodb-table.html)
- [DynamoDB PITR](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/PointInTimeRecovery.html)
- [온디맨드 용량 모드](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/on-demand-capacity-mode.html)
- [DynamoDB 요금](https://aws.amazon.com/dynamodb/pricing/)
