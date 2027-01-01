# SQLite 대화 저장

루트 README.md의 rooms / participants / messages 구조와 저장 실패 시 채팅을 계속한다는 정책을 구현했다. 저장된 대화의 조회 API와 화면, 보관 기간은 아직 구현하거나 확정하지 않는다.

이번 회원 기능 요청으로 users와 auth_sessions를 추가하고 participants에 nullable user_id 외래키를 연결했다. 기존 기록은 보존한다. 회원 스키마·API·확장 방법은 [AUTH.md](./AUTH.md)에 있다. 회원 인증 DB 쓰기 실패는 채팅과 달리 실패 응답으로 처리한다.

## 기능과 목적

- 매칭된 방과 두 참여자의 별명·브라우저 ID 해시를 저장한다.
- 유효한 전송 요청마다 메시지 한 행을 저장한다.
- 퇴장·연결 해제·정상 서버 종료 시 방의 종료 시각을 갱신한다.
- 설정된 유지 시간(기본 120초) 만료 시 타이머를 정리하고 고정된 만료 시각을 ended_at에 기록한다.
- 방이 닫힌 후에도 방·참여자·메시지 행을 삭제하지 않는다.
- DB 오류는 채팅을 중단시키지 않는다. 로그에는 작업 이름과 오류 코드만 남긴다.

## 파일과 실제 코드

| 파일 | 역할 |
|---|---|
| [db/schema.sql](./db/schema.sql) | 테이블, 외래키, 인덱스, 제약과 트리거 |
| [db/store.mjs](./db/store.mjs) | 파일 생성, prepared statement, 트랜잭션, 저장 실패 처리 |
| [db/init.mjs](./db/init.mjs) | 서버 실행 없이 DB 초기화 |
| [identity.mjs](./identity.mjs) | auth.clientId 검증과 SHA-256 해시 생성 |
| [services/rooms.mjs](./services/rooms.mjs) | 실시간 방과 DB 방 ID 연결, 생성·종료 저장 |
| [handlers/chat.mjs](./handlers/chat.mjs) | 검증한 메시지의 저장과 전달 |

별도 DB 서버나 DB용 npm 패키지 설치 없이 Node.js 내장 `node:sqlite`를 사용한다. 프로젝트 최소 버전은 package.json 기준 Node.js 22.13.0이다. 현재 WSL의 Node.js 26.15.1과 SQLite 3.54.1에서 검증했다. [Node.js SQLite 공식 문서](https://nodejs.org/api/sqlite.html)

## ERD와 테이블

```mermaid
erDiagram
    rooms ||--|{ participants : contains
    rooms ||--o{ messages : contains
    participants ||--o{ messages : sends
    rooms {
        INTEGER id PK
        INTEGER started_at
        INTEGER ended_at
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
```

SQLite에는 README의 BIGINT 자동 증가 PK와 DATETIME을 그대로 적용하는 대신 `INTEGER PRIMARY KEY`와 Unix epoch 밀리초 정수를 사용했다. VARCHAR 대신 TEXT와 CHECK로 길이를 제한한다. 타임스탬프는 소켓의 sentAt과 같은 단위이다. ended_at은 대화 중에는 NULL이다.

실시간 방 ID는 기존 UUID를 유지한다. DB에는 별도의 정수 방 ID를 사용하며 메모리 방의 databaseRecord로 두 식별자를 연결한다. DB ID나 브라우저 ID 해시는 소켓 응답으로 공개하지 않는다.

## 개념과 설계 이유

**외래키**는 존재하지 않는 방이나 참여자를 참조하지 못하게 한다. messages의 `(participant_id, room_id)` 복합 외래키는 발신자가 해당 방에 속하도록 보장한다. 모든 연결에서 `PRAGMA foreign_keys = ON`을 명시한다. [SQLite 외래키 문서](https://www.sqlite.org/foreignkeys.html)

**트랜잭션**은 방 한 행과 참여자 두 행을 함께 저장한다. 두 번째 참여자 저장이 실패해도 첫 번째 참여자나 방만 남지 않고 전체를 롤백한다. 저장 함수는 참여자가 정확히 두 명인지 검사하고 DB 트리거는 세 번째 참여자의 삽입·이동을 막는다. 같은 방의 별명은 UNIQUE 제약으로 다르게 유지한다.

**Prepared statement**의 `?`에 값을 바인딩하므로 메시지를 SQL 문자열에 합치지 않는다. 본문 안의 따옴표와 SQL 문장도 텍스트로 저장한다.

**해시 저장**은 브라우저가 보낸 UUID v4를 소문자로 정규화한 뒤 SHA-256으로 변환한다. 원래 clientId는 DB나 로그에 남기지 않는다. 해시는 소유자 식별을 위한 값이며, 메시지 본문과 별명은 README대로 평문 저장한다.

**동기 저장**은 현재 단일 프로세스에서 방 상태 변경과 DB 작업 중 다른 이벤트가 끼어들지 않게 한다. 저장 후 이벤트를 보내며 실패하면 그대로 전달한다. WAL과 최대 250ms의 파일 잠금 대기를 사용한다. 이 방식은 DB 작업 동안 이벤트 루프를 점유하므로 현재 MVP 범위에서 사용하며 대규모 운영용 비동기 구조는 별도 설계가 필요하다.

## 데이터 무결성

- STRICT 테이블로 저장 타입을 확인한다.
- 브라우저 ID 해시는 소문자 16진수 64자리이다.
- 별명은 1~30자이며 같은 방에서 중복되지 않는다.
- DB의 메시지 길이는 SQLite length 기준 1~500자이다. 서버는 기존 프론트와 같은 JavaScript length 기준을 적용하므로 이모지 등은 더 엄격하게 제한된다.
- 종료 시각은 시작 시각보다 빠를 수 없다.
- DB에서도 종료된 방에 새 메시지를 넣지 못하도록 트리거를 적용한다.
- 참조되는 방·참여자를 임의로 삭제하지 못하게 하고 정상 코드에는 기록 삭제 기능을 두지 않는다.

동일 브라우저의 여러 탭은 같은 해시를 사용할 수 있다. 실시간 매칭은 기존 계약대로 소켓 연결별로 구분한다.

## 실행과 설정

프로젝트 루트의 WSL Bash에서 실행한다.

```bash
source ~/.nvm/nvm.sh
node server/db/init.mjs
node server/index.mjs
```

기본 파일은 `server/data/campfire.sqlite`이다. 초기화 명령 없이 서버를 시작해도 자동 생성된다. 기존 파일이 있으면 테이블과 기록을 유지한다. schema.sql은 기존 채팅 테이블을 준비하고 migrate.mjs가 migrations/의 버전별 변경을 적용한다. 적용한 SQL 파일을 수정하지 말고 다음 번호 파일을 추가한다. 버전 기록과 각 SQL은 같은 트랜잭션으로 반영된다.

경로를 지정하려면 환경변수를 사용한다. 상대 경로는 실행 시 현재 디렉터리 기준이다.

```bash
DB_PATH=./server/data/dev.sqlite node server/index.mjs
```

파일로 관리하려면 `server/.env.example`을 `server/.env`로 복사하고 다음처럼 명시적으로 읽는다.

```bash
node --env-file=server/.env server/index.mjs
```

`server/.gitignore`로 기본 데이터 폴더와 SQLite 파일·부속 파일을 Git에서 제외했다. DB_PATH를 server/ 밖으로 지정하면 그 경로는 별도로 Git 제외 여부를 확인해야 한다. 보관 기간이 미정이므로 자동 삭제는 없다.

Ctrl+C와 SIGTERM은 io.close()를 호출하여 방 종료 저장 후 DB를 닫는다. 강제 종료나 전원 차단에서는 ended_at이 NULL인 기록이 남을 수 있다. SQLite는 트랜잭션 무결성을 처리하지만 이 경우 실제 대화 종료 시각을 추정하여 보충하지 않는다.

## 프론트 C 담당자 연동 사항

main의 clientId.ts와 socket.ts에서 브라우저 UUID 생성·보관 및 auth 전달이 반영되었다. 정상적으로 localStorage를 사용할 수 있으면 같은 브라우저의 연결은 같은 해시로 저장된다. 저장소를 사용할 수 없을 때는 페이지 내 임시 ID를 사용한다. 계약 예시는 [API.md](./API.md)의 브라우저 ID 절에 있다.

별도 클라이언트가 ID를 생략해도 채팅과 저장은 동작하지만 연결별 임시 ID의 해시이므로 다음 연결과 연관 지을 수 없다. 명시한 ID가 잘못되면 INVALID_CLIENT_ID로 연결을 거절한다. main의 홈·종료 화면에 남은 미저장 안내 문구는 실제 DB 정책에 맞게 B·C가 수정해야 한다.

## 실패 정책과 예외

| 상황 | 동작 |
|---|---|
| 디렉터리·DB 파일 생성/열기 실패 | open 오류 코드를 남기고 메모리 채팅을 계속한다. |
| 방·참여자 저장 실패 | 트랜잭션 롤백 후 실시간 매칭은 유지한다. 해당 방의 후속 메시지는 저장하지 못한다. |
| 메시지 저장 실패 | 오류 코드를 남기고 양쪽에 메시지를 전달한다. |
| 종료 시각 저장 실패 | 실시간 방은 정상 정리한다. DB ended_at은 NULL일 수 있다. |
| 파일 잠금 | 최대 250ms 대기 후 실패하면 같은 정책을 적용한다. |
| 잘못된 메시지·방 밖 전송 | 전달과 저장 모두 하지 않는다. |

실패한 기록은 자동 재시도하거나 나중에 보충하지 않는다. 사용자에게 저장 성공 여부를 알리는 새 소켓 이벤트도 추가하지 않았다. 따라서 화면에 보이는 메시지가 모두 저장되었다고 보장하는 정책은 아니다. 이는 README의 저장 실패 시 채팅 지속 방침을 따른다.

## 테스트 방법과 결과

```bash
node --test server/test/*.test.mjs
```

전체 63개 테스트 중 기존 채팅 DB 전용 11개는 실제 SQLite를 사용해 다음을 검증한다. 회원·세션·이전 스키마 보존 검증은 auth.test.mjs에도 있다.

- 방·두 참여자 저장, 브라우저 ID 해시와 원문 미저장
- 메시지 한 행 저장, 발신 참여자와 sentAt 일치, SQL 문장의 텍스트 저장
- 잘못된 메시지와 방 밖 전송의 미저장
- 퇴장·연결 해제 후 보존, 같은 브라우저 해시의 재사용
- 실제 파일 재접속 후 기록 보존과 정상 종료 시각 갱신
- 다른 방의 참여자, 세 번째 참여자, 종료된 방 전송 차단
- 메시지·방·종료 시각·DB 열기 실패 시에도 채팅·정리 지속
- 잘못된 auth.clientId의 연결 거절

테스트용 DB는 메모리 또는 별도 임시 폴더에 만들어 실제 개발 DB에 테스트 대화를 남기지 않는다. 실제 브라우저 연동과 저장 안내 화면은 아직 검증하지 않았다.
