# 개발 DynamoDB 테이블 키와 조회 설계

분리 DynamoDB 스키마는 **23개 테이블**이다. 최초 SQLite 기준 17개에서 채팅 본문용 `messages`를 제외해 16개를 유지하고, 게시판 3개, 오늘의 단어 2개, 게임 랭킹 1개와 게임 통계 1개를 추가했다. 기존 `board_entries`를 포함하면 게시판 테이블은 총 4개다.

| 영역 | 테이블 수 |
|---|---:|
| 회원·인증 | 4 |
| 도감·업적 | 5 |
| 방·참여자 | 2 |
| 게시판 | 4 |
| 오늘의 단어 | 2 |
| 게임 랭킹 | 1 |
| 게임 통계 | 1 |
| 감사·오류 | 4 |
| **합계** | **23** |

채팅 본문은 새 저장소에 쓰지 않는다. `rooms`에는 방 ID, 시작·종료 시각, 상태와 방별 메시지 수를 보존한다. 같은 테이블에 한국 시간 기준 일별 메시지 집계 항목도 둔다. `participants`에는 참여자 ID, 방 ID, 브라우저 ID 해시와 닉네임을 보존한다. 게시판 본문은 `board_entries`에 저장한다.

## 기본 키

| SQLite 기준 이름 | 파티션 키 | 정렬 키 | 데이터와 조회 |
|---|---|---|---|
| accounts | username (S) | - | 소문자 아이디로 직접 조회. 원래 표기, 해시·salt, 권한 검증용 버전 보존 |
| administrators | username (S) | - | 소문자 아이디로 권한 항목 직접 조회 |
| account_activity | username (S) | - | 가입·로그인 시각을 소문자 아이디로 조회 |
| sessions | token_hash (S) | - | 토큰 해시로 세션 직접 조회 |
| cat_album | username (S) | cat (N) | 회원별 고양이 번호로 Query |
| album_imports | digest (S) | - | 중복 병합 방지 해시 직접 조회 |
| album_encounters | username (S) | request_id (S) | 회원·요청 ID로 직접 조회 |
| achievement_counts | username (S) | source (S) | 회원별 업적 출처 Query |
| achievement_secrets | username (S) | secret (S) | 회원별 비밀 업적 Query |
| rooms | id (S) | - | 방 시작·종료 시각, 상태, 방별 message_count와 일별 집계 |
| participants | id (S) | - | 방 ID, 브라우저 ID 해시, 닉네임 |
| board_entries | id (S) | - | 게시글·댓글·답글 본문, 작성자, 분류, 부모 글 ID, 댓글 수 |
| board_reactions | entry (S) | author_emoji (S) | 글·댓글별 작성자와 이모지 조합 |
| board_reply_targets | id (S) | - | 답글 ID와 대상 댓글 ID |
| board_photos | id (S) | - | 게시글 ID와 첨부 사진 |
| daily_words | day (S) | - | 한국 시간 날짜별 오늘의 단어 |
| daily_plays | day (S) | browser (S) | 시작·추측·정답 시각, 추측 목록, 손님이 등록한 이름, 계정별 참여 연결 |
| game_scores | game (S) | owner (S) | 다트·요트 다이스·숫자야구·단어 맞추기 랭킹. 게임별 Query, 소유자마다 최고 기록 하나 |
| game_plays | day (S) | mode_game (S) | 한국 시간 날짜별 미니게임 시작 판 수. `mode_game`은 `duel#yacht` 형식이고 mode와 game도 따로 저장 |
| admin_events | id (S) | - | 관리자 작업 기록 |
| client_errors | id (S) | - | 브라우저 오류 기록 |
| album_error_details | error_id (S) | - | 브라우저 오류 ID로 도감 오류 상세 조회 |
| server_events | id (S) | - | 서버 오류 기록 |

전체 키 정의는 [sqlite-table-schema.mjs](../db/dynamodb/sqlite-table-schema.mjs)에 있다. S는 문자열, N은 숫자다. 기존 SQLite 정수 ID는 문자열로 변환해 기존 값을 별도 속성에 보존하고 DynamoDB에서 생성된 UUID도 문자열로 사용한다. SQLite에서 이전된 방·참여자는 현재 단일 테이블의 legacy 키를 그대로 보존한다. 게시판의 공개 ID는 숫자로 유지하고 DynamoDB 기본 키는 `POST#<id>` 또는 `COMMENT#<id>` 문자열로 저장한다.

## 게시판 저장 범위

- `board_entries`는 글·댓글·답글과 작성자 정보를 저장한다. 번호 발급, 작성자별 등록 제한, 반응 개수·작성자별 반응 상태, 삭제 진행 상태도 이 테이블에서 관리한다. SQLite의 임시 `board_recent`는 별도 영구 테이블로 만들지 않는다.
- `board_reactions`의 `author_emoji`는 반응 작성자의 해시와 이모지를 결합한다. 반응을 추가하거나 취소할 때 글·댓글의 집계도 함께 갱신한다.
- `board_photos`는 사진을 별도로 보관한다. 사진을 추가·교체·삭제할 때 게시글의 `hasPhoto`도 같이 갱신한다.
- `board_reply_targets`의 `reply_to`는 답글이 가리키는 댓글 ID다. 대상 댓글만 삭제하면 이미 달린 답글과 대상 번호를 유지한다. 게시글 전체를 삭제하면 댓글·답글·사진·반응을 함께 정리한다.

작성자만 글과 댓글을 수정할 수 있고, 작성자와 관리자가 삭제할 수 있다. 관리자가 다른 사람의 글을 삭제하면 삭제 표시, 권한 확인, `admin_events` 기록을 한 트랜잭션으로 처리한다. 삭제가 시작되면 대상에 새 반응이나 답글을 등록할 수 없으며, 정리 도중 실패한 경우 같은 삭제 요청으로 이어서 처리한다.

오늘의 단어는 계정별 하루 한 번 참여를 유지하고 관리자 기록을 랭킹과 시작·정답 집계에서 제외한다. 손님으로 맞힌 뒤 로그인하면 기록에 계정을 붙이고 계정별 연결 항목을 같은 트랜잭션으로 만든다. 그 계정의 당일 기록이 이미 있으면 손님 기록을 그대로 둔다.

게임 랭킹의 `owner`는 회원이면 `account:<소문자 아이디>`, 손님이면 `browser:<랭킹 쿠키 해시>:<소문자 이름>`이다. 기록이 없거나 더 좋은 기록(점수는 높을 때, 시간은 짧을 때)일 때만 조건부로 저장한다. 목록은 게임 하나를 강한 일관성으로 끝까지 읽고 관리자를 제외한다.

## 조회 경로와 보조 데이터

초기 구현은 기본 테이블의 강한 일관성 읽기를 사용한다. 아직 GSI를 생성하지 않는다. 전체 조회는 페이지를 끝까지 읽으며, 예산 초과·읽기 오류는 부분 성공으로 표시하지 않는다. Scan 여러 페이지는 하나의 전역 스냅샷이 아니므로 동시 쓰기 중 목록과 통계는 갱신 시점 차이가 있을 수 있다. 이 방식의 비용과 지연은 데이터 규모에 비례하므로 운영 이전에 실측해야 한다.

| 기능 | 조회 및 조건 |
|---|---|
| 가입·로그인 | accounts와 sessions의 기본 키로 강한 읽기. 가입 시 accounts와 account_activity를 조건부 트랜잭션으로 생성한다. 대소문자 무시 중복 방지는 소문자 기본 키로 보장한다. |
| 세션 취소 | token_hash로 세션을 강하게 읽고 accounts의 authVersion을 검증한다. 전체 취소는 accounts 버전을 조건부 증가시켜 이전 세션을 즉시 무효화한다. 회원별 세션 목록·건수는 sessions를 페이지별 강한 Scan으로 읽어 유효 기간과 현재 버전을 검사한다. 동시 변경 시 accounts의 sessionSetVersion으로 재시도한다. |
| 관리자 권한 | administrators의 항목과 accounts의 버전을 검사한다. 권한 변경과 버전 증가·감사 기록을 한 트랜잭션으로 처리한다. |
| 도감 | cat_album은 username으로 Query한다. album_imports·album_encounters의 조건부 생성과 도감 변경을 트랜잭션으로 처리한다. 여러 고양이를 한 번에 변경할 때 DynamoDB 트랜잭션 한도를 검사하고, 초과 시 분할해 부분 합산하지 않는다. |
| 업적 | achievement_counts·achievement_secrets를 username으로 Query한다. 중복·역순 갱신을 막기 위해 출처 항목의 버전 비교와 비밀 업적의 조건부 생성을 사용한다. 합계는 출처 항목에서 계산하며 동시 조회는 전역 스냅샷을 보장하지 않는다. |
| 방·참여자 | rooms는 ID로, participants는 id로 조회한다. 방 생성 시 방과 두 참여자를 한 트랜잭션으로 만든다. 방별 참여자 목록은 participants의 강한 Scan 후 room_id로 제한한다. 참여자 여부를 검사할 때는 메모리 방 구성과 해당 참여자의 기본 키를 검증한다. |
| 메시지 수 | 메시지를 전달한 뒤 방의 message_count와 같은 테이블의 `METRIC#MESSAGES#YYYY-MM-DD#버킷` 항목을 한 트랜잭션으로 증가시킨다. 날짜는 전송 시각의 한국 시간 기준이며, 버킷은 방 ID로 정한다. |
| 게시판 | board_entries의 실제 글과 댓글을 강한 Scan으로 읽고 parent·category·id를 적용해 정렬·페이지 처리한다. 공용 번호 및 작성자별 제한 상태는 board_entries에 예약 접두사의 별도 항목으로 두고 실제 글·댓글과 필터로 구분한다. 번호·제한·글·부모 댓글 수는 트랜잭션과 버전 조건으로 처리한다. |
| 관리자 | accounts, sessions, rooms, participants와 오류·감사 테이블을 강한 Scan으로 읽고 기존 API의 검색·정렬·기간 조건을 적용한다. 방·참여자 통계는 방 시작일, 메시지는 전송일 기준으로 계산한다. 오류는 `SYSTEM#SEQUENCE`로 발급한 번호를 사용해 클라이언트 5,000개·서버 100개 슬롯에 보관한다. 클라이언트 오류 조회는 7일 이내로 제한하고, 도감 오류 상세는 해당 슬롯과 함께 갱신한다. |

이전 시 원본 `METRIC#<날짜>#<버킷>`의 `COUNTS.messages`를 `splitMessageMetric`으로 변환해 rooms의 일별 집계 항목을 채운다. 방의 기존 messageCount는 각 방의 message_count로 따로 보존한다. 운영 전환 후 중복 합산을 피하려면 날짜별 집계의 초기값은 신규 쓰기를 시작하기 전에 이전하고 키와 건수를 대조한다.

## 상태와 무결성

- GSI 없음은 위의 전체 조회 방식을 선택한 현재 설계다. 규모가 커져 GSI를 도입하면 최종 일관성에 따른 목록 지연을 API 수준에서 별도로 검토한다.
- 보조 항목의 예약 ID는 일반 입력이 생성할 수 없는 접두사로 구분하고 Scan 결과에서 제외한다. 현재 실제 사용자명은 영문·숫자·밑줄만 허용한다. 각각의 예약 키와 속성은 어댑터 구현 시 고정하고 마이그레이션에서 충돌을 검증한다.
- DynamoDB는 외래 키와 SQLite 트리거를 실행하지 않는다. 계정·세션·방·참여자·게시판 부모의 존재 및 버전 조건을 실제 쓰기 트랜잭션에서 확인한다.
- 세션·중복 방지의 유효성은 expires_at을 서버에서 확인한다. TTL 삭제 지연에 의존하지 않는다. TTL 활성화는 별도 설정과 검증이 필요하다.
- 방·참여자·게시글은 TTL을 지정하지 않는다. 기존 메시지 본문 삭제와 백업 처리는 별도 작업이다.

## 범위와 검증 상태

개발 서버는 `DB_DRIVER=dynamodb-split`로 분리 저장소를 선택한다. 서버 시작 시 시드니 개발 테이블 23개의 상태와 기본 키를 검증한다. 설정이나 연결이 잘못되면 시작을 중단한다. 기존 `sqlite`와 `dynamodb` 설정은 각각 SQLite와 단일 DynamoDB를 선택한다.

프로젝트 루트에서 PowerShell로 개발 서버를 실행한다. `flowcat`은 로컬 AWS 프로필이다.

```powershell
$env:AWS_PROFILE = "flowcat"
$env:AWS_REGION = "ap-southeast-2"
$env:DYNAMODB_SPLIT_ENV = "dev"
$env:DB_DRIVER = "dynamodb-split"
node server/index.mjs
```

`SPLIT_PARITY_INTEGRATION=1`로 실행하는 [서버 통합 테스트](../test/split-parity.integration.test.mjs)는 시드니 개발 테이블에서 실제 HTTP와 Socket.IO 경로를 검증한다. 테스트용 계정·방과 예약 키는 종료 시 정리한다.

운영 서버는 단일 테이블 `flowcat-chat-prod`를 사용하며 분리 저장소의 운영 설정은 이전·대조와 전환 단계에서 연결한다. 이전 대상에서 기존 채팅 본문은 제외하고 방별 메시지 수와 일별 집계는 보존한다. 기존 운영 본문과 DynamoDB 및 EC2 SQLite 백업의 처리는 별도 작업이다.
