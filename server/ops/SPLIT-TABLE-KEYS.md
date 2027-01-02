# 개발 DynamoDB 테이블 키와 조회 설계

기존 16개와 최신 기능에 필요한 5개를 포함해 개발 테이블 21개가 ACTIVE이며 아래 기본 키를 사용한다. 대화 본문 저장 테이블은 새 구조에 포함하지 않는다. 새 저장소는 아직 실제 서버에 연결되지 않았다.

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
| rooms | id (S) | - | 방 ID로 직접 조회. 메시지 본문 없이 message_count 저장 |
| participants | id (S) | - | 참여자 ID로 직접 조회. 방 ID와 브라우저 ID 해시를 속성으로 저장 |
| board_entries | id (S) | - | 게시글·댓글 ID로 직접 조회. parent·category 등을 속성으로 저장 |
| admin_events | id (S) | - | 관리자 작업 기록 |
| client_errors | id (S) | - | 브라우저 오류 기록 |
| album_error_details | error_id (S) | - | 브라우저 오류 ID로 도감 오류 상세 조회 |
| server_events | id (S) | - | 서버 오류 기록 |

### 최신 기능을 위한 추가 저장 영역

아래 필드와 관계는 origin/main의 SQLite 스키마와 서버 구현을 기준으로 한다. 개발 테이블의 기본 키는 반응 `entry`/`author_emoji`, 답글 대상과 사진은 `id`, 날짜별 단어는 `day`, 플레이는 `day`/`browser`로 정한다. 키는 모두 문자열이다. 반응의 세 필드로 된 SQLite 키는 글·댓글 ID를 `entry`에, 작성자 해시와 이모지를 구분자를 포함해 `author_emoji`에 결합한다. 작성자 해시는 64자리 소문자 16진수로 검증한다.

| 영역 | 원본 필드 | 관계와 기능 |
|---|---|---|
| board_reactions | entry, author, emoji | 글·댓글과 작성자·이모지 조합별 반응. 원본 SQLite의 복합 기본 키는 세 필드다. 반응 변경과 글·댓글별 집계의 정합성을 함께 보장한다. |
| board_reply_targets | id, reply_to | 댓글 ID와 답글 대상 댓글 ID. 원본 댓글이 삭제된 뒤에도 답글의 대상을 표시하기 위한 기록이다. |
| board_photos | id, photo | 게시글 ID와 첨부 사진. 사진 변경·삭제와 게시글의 사진 표시 상태를 함께 처리한다. |
| daily_words | day, word | 한국 시간 날짜별 오늘의 단어. 이미 정한 날짜의 단어를 유지하고 이전 단어 조회를 지원한다. |
| daily_plays | day, browser, username, started_at, guessed_at, solved_at, guesses | 날짜·브라우저별 진행 기록. 계정별 중복 참여 제한과 날짜별 정답 순서 조회를 지원한다. |

SQLite의 board_recent는 임시 테이블이며 영구 저장 테이블 수에 포함하지 않는다. 로그인 사용자의 게시판 작성자 확인, 글·댓글 수정·삭제, 이모지 반응, 사진 및 답글 기능도 새 저장소에서 유지해야 한다. 오늘의 단어 분리 저장소는 단독 테스트가 가능하며 게시판 저장소 및 서버 연결은 구현되지 않았다.

S는 문자열, N은 숫자다. 기존 SQLite 정수 ID는 문자열로 변환해 기존 값을 별도 속성에 보존하고 DynamoDB에서 생성된 UUID도 문자열로 사용한다. 충돌을 막기 위해 SQLite에서 이전된 방·참여자 ID는 현재 단일 테이블에 있는 legacy 키를 그대로 보존한다. 게시판의 공개 숫자 ID는 숫자 속성으로 유지하고 기본 키는 구분 가능한 문자열로 변환한다.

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

현재 확인된 것은 테이블 상태와 기본 키다. 위 조회 경로는 2단계에서 구현할 설계이며, 16개 테이블에 연결된 앱 테스트나 비용·성능 측정은 아직 수행하지 않았다. 메시지 일별 통계 보존, 예약 키의 정확한 배치와 테이블별 IAM 정책은 구현 중 트랜잭션과 함께 검증해야 한다.
