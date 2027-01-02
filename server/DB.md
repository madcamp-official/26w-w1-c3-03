# SQLite 대화 저장

**새 정책:** 실시간 메시지 본문은 저장하지 않는다. 방과 참여자의 식별 정보, 종료 시각과 방별 메시지 수는 계속 저장한다. 아래의 메시지 저장 설명은 이전 구현의 기록이다. 이미 저장된 메시지 삭제는 수행하지 않았다.

이 문서는 SQLite 드라이버 설명이다. DynamoDB 드라이버·기존 데이터 이전·운영 전환은 [DYNAMODB.md](./DYNAMODB.md)를 참고한다. `DB_DRIVER`의 기본값은 sqlite이며 운영 전환은 별도 절차다.

루트 README.md의 rooms / participants / messages 구조와 저장 실패 시 채팅을 계속한다는 정책을 구현했다. 저장된 대화의 조회 API와 화면, 보관 기간은 아직 구현하거나 확정하지 않는다.

## 기능과 목적

- 매칭된 방과 두 참여자의 별명·브라우저 ID 해시를 저장한다.
- 유효한 전송 요청마다 메시지 한 행을 저장한다.
- 퇴장·연결 해제·정상 서버 종료 시 방의 종료 시각을 갱신한다.
- 방이 닫힌 후에도 방·참여자·메시지 행을 삭제하지 않는다.
- DB 오류는 채팅을 중단시키지 않는다. 로그에는 작업 이름과 오류 코드만 남긴다.

## 파일과 실제 코드

| 파일 | 역할 |
|---|---|
| [db/schema.sql](./db/schema.sql) | 테이블, 외래키, 인덱스, 제약과 트리거 |
| [db/store.mjs](./db/store.mjs) | 파일 생성, prepared statement, 트랜잭션, 저장 실패 처리 |
| [db/daily.mjs](./db/daily.mjs) | 오늘의 단어의 정답과 참여 기록 |
| [db/ranking.mjs](./db/ranking.mjs) | 혼자 하는 게임 네 개의 랭킹 |
| [db/init.mjs](./db/init.mjs) | 서버 실행 없이 DB 초기화 |
| [identity.mjs](./identity.mjs) | auth.clientId 검증과 SHA-256 해시 생성 |
| [services/rooms.mjs](./services/rooms.mjs) | 실시간 방과 DB 방 ID 연결, 생성·종료 저장 |
| [handlers/chat.mjs](./handlers/chat.mjs) | 검증한 메시지의 저장과 전달 |

별도 DB 서버나 npm 패키지 설치 없이 Node.js 내장 `node:sqlite`를 사용한다. 현재 WSL의 Node.js 26.15.1과 SQLite 3.54.1에서 검증했다. Node.js 22.12에서는 실행·테스트 명령에 `--experimental-sqlite`가 필요하다. [Node.js 22.12 공식 문서](https://nodejs.org/download/release/v22.12.0/docs/api/sqlite.html)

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

오늘의 단어는 대화와 따로 저장한다. `daily_words`는 한국 시간 날짜마다 정답 하나를, `daily_plays`는 날짜와 브라우저마다 기록 하나를 갖는다. 같은 계정은 하루에 기록을 하나만 가질 수 있다. 브라우저 값은 오늘의 단어 전용 쿠키의 해시이며 `participants.client_id_hash`와 이어지지 않는다. 랭킹은 `solved_at` 순서로 읽는다. `daily_names`는 로그인하지 않고 맞힌 사람이 등록한 이름이며, 이름도 아이디도 없는 기록은 랭킹에 나오지 않는다.

혼자 하는 다트, 요트 다이스, 숫자야구, 단어 맞추기의 랭킹은 `game_scores`에 저장한다. `owner`는 회원이면 `account:아이디`, 손님이면 `browser:랭킹 전용 쿠키의 해시:이름`이고, 게임과 `owner`마다 최고 기록 하나만 둔다. `score`는 다트와 요트 다이스는 점수, 숫자야구와 단어 맞추기는 걸린 시간(ms)이며 시간은 짧을수록 좋다. 손님도 같은 표에 있어서 계정 외래키는 두지 않는다. 이 쿠키도 `participants.client_id_hash`와 이어지지 않는다.

미니게임을 시작한 판 수는 `game_plays`에 날짜, 대전/솔로, 게임별로 센다. 누가 했는지는 저장하지 않는다. 세는 기준은 [GAME-PLAYS.md](./GAME-PLAYS.md)에 있다.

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

기본 파일은 `server/data/campfire.sqlite`이다. 초기화 명령 없이 서버를 시작해도 자동 생성된다. 기존 파일이 있으면 테이블과 기록을 유지한다. 스키마의 CREATE IF NOT EXISTS는 새로운 구조를 만드는 초기화이며 향후 컬럼 변경을 위한 마이그레이션 기능은 아니다.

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

현재 프론트에는 clientId 생성·보관과 auth 전달이 아직 없다. 이를 임의로 수정하지 않았다. 브라우저별 기록 연결을 위해 C가 localStorage에 UUID v4를 보관하고 `io({ auth: { clientId }, ... })`로 보내야 한다. 예시는 [API.md](./API.md)의 브라우저 ID 절에 있다.

ID 생략 시 채팅과 저장은 동작하지만 연결별 임시 ID의 해시이므로 브라우저의 다음 연결과 연관 지을 수 없다. 명시한 ID가 잘못되면 INVALID_CLIENT_ID로 연결을 거절한다. 대화 저장 안내 화면은 B·C 담당 범위로 남겨 두었다.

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

전체 28개 테스트가 통과했다. DB 전용 11개는 실제 SQLite를 사용해 다음을 검증한다.

- 방·두 참여자 저장, 브라우저 ID 해시와 원문 미저장
- 메시지 한 행 저장, 발신 참여자와 sentAt 일치, SQL 문장의 텍스트 저장
- 잘못된 메시지와 방 밖 전송의 미저장
- 퇴장·연결 해제 후 보존, 같은 브라우저 해시의 재사용
- 실제 파일 재접속 후 기록 보존과 정상 종료 시각 갱신
- 다른 방의 참여자, 세 번째 참여자, 종료된 방 전송 차단
- 메시지·방·종료 시각·DB 열기 실패 시에도 채팅·정리 지속
- 잘못된 auth.clientId의 연결 거절

테스트용 DB는 메모리 또는 별도 임시 폴더에 만들어 실제 개발 DB에 테스트 대화를 남기지 않는다. 실제 브라우저 연동과 저장 안내 화면은 아직 검증하지 않았다.
