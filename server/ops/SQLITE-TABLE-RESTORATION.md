# SQLite 테이블 기준 DynamoDB 분리 검토

2027-01-02 기준 운영 데이터는 flowcat-chat-prod에 있다. 전환 이후의 변경도 여기에 저장되므로 과거 SQLite 백업만 사용해서 복원하면 최신 데이터가 빠진다.

## 목표

server/db/schema.sql의 17개 테이블 중 메시지 본문 테이블을 제외한 16개를 DynamoDB의 독립 테이블로 구성한다. 방별 메시지 수는 rooms에 둔다. DynamoDB 키·인덱스 및 동시성 제어에 필요한 속성은 설계 과정에서 명시한다.

| SQLite 테이블 | 현 운영 DynamoDB의 주요 원본 |
|---|---|
| accounts | ACCOUNT# / PROFILE의 username, salt, passwordHash |
| administrators | PROFILE의 isAdmin |
| account_activity | PROFILE의 registeredAt, lastLoginAt |
| sessions | SESSION# / META. 현재 계정 authVersion과 일치하는 미만료 세션 확인 |
| cat_album | ACCOUNT# / ALBUM의 cats 맵을 고양이별 항목으로 분해 |
| album_imports | ACCOUNT# / IMPORT# |
| album_encounters | ACCOUNT# / MEET# |
| achievement_counts | ACCOUNT# / ACHIEVEMENT#SOURCE# |
| achievement_secrets | ACCOUNT# / ACHIEVEMENT#TOTALS의 secrets |
| rooms | ROOM# / META |
| participants | ROOM# / PARTICIPANT# |
| messages | 본문 테이블을 생성하지 않음. 방별 메시지 수는 rooms에 저장 |
| board_entries | BOARD#POST# / META 및 COMMENT# |
| admin_events | LOG#ADMIN / EVENT# |
| client_errors | LOG#CLIENT / SLOT# |
| album_error_details | client 오류 항목의 상세 정보 |
| server_events | LOG#SERVER / SLOT# |

## 별도 보존·재구성해야 할 정보

- PROFILE의 authVersion, passwordVersion, sessionSetVersion은 현재 로그인 취소와 동시성 검증에 사용한다. 기존 컬럼만 복원하며 버리면 세션 무효화가 달라질 수 있다.
- MEMBERS#, METRIC#, VISITOR#, 게시판 FEED·SEQUENCE·RATE, 업적 TOTALS, 로그 SEQUENCE와 SYSTEM 항목은 조회·통계·중복 방지·이전 검증에 쓰인다. 적절한 테이블과 키로 옮기거나 원본에서 정확하게 재구성해야 한다. 각 항목의 보존 방법은 구현과 테스트로 확정한다.
- 기존 SQLite의 정수 방·참여자·메시지 ID와 전환 이후 생성된 UUID를 모두 지원해야 한다. 이미 변환된 운영 ID를 현재 SQLite 백업으로 덮어쓰지 않는다.
- 만료된 세션과 TTL 항목은 물리적으로 삭제됐을 수 있다. 현재 유효한 상태를 기준으로 이전하고 없는 값을 만들어 내지 않는다.
- DynamoDB는 SQLite의 외래 키·트리거를 그대로 실행하지 않는다. 방 참여자·메시지·게시글의 참조 조건과 가입·로그인 활동 기록은 애플리케이션 검증과 조건부 트랜잭션으로 유지한다.
- 방·메시지 및 게시판 데이터는 종료 후에도 보존한다. 채팅 데이터와 회원 정보를 새로 연결하지 않는다.

## 저장 경로 변경 시 확인할 조회

SQLite의 보조 인덱스를 DynamoDB에서 이름만 복제할 수는 없다. DynamoDB의 Query는 파티션 키의 정확한 값이 필요하고, GSI는 최종 일관성으로 동작한다. 따라서 세션 취소나 메시지 유효성처럼 최신 상태가 필요한 경로는 GSI의 결과만으로 판단하지 않는다.

| 기능 | 필요한 조회 및 일관성 |
|---|---|
| 로그인 | 대소문자를 정규화한 username으로 회원을 읽고 token_hash로 세션과 권한 버전을 검증한다. |
| 전체 세션 취소 | username으로 세션을 찾고 계정 버전을 원자적으로 갱신한다. 동시 로그인과 취소가 겹쳐도 취소된 세션이 유효해지면 안 된다. |
| 도감·업적 | username으로 고양이·업적 출처와 중복 방지 기록을 조회하고 관련 변경을 원자적으로 적용한다. |
| 채팅 | room_id로 참여자를 조회한다. 활성 방과 참여자를 확인하고 메시지 본문 없이 방별 건수만 기록한다. |
| 게시판 | 분류별·전체 글 목록은 ID 내림차순, 댓글은 부모별 ID 오름차순을 유지한다. 새 글·댓글 번호와 작성 횟수 제한은 동시 요청에도 원자적으로 관리한다. |
| 관리자 | 회원 목록과 활성 세션 수, 날짜별 통계, 최근 감사·오류 기록의 조회와 현재 API 결과를 유지한다. |

초기 키 정의는 sqlite-table-schema.mjs에 있다. 이 정의만으로 위 조회를 지원한다고 간주하지 않는다. 보조 인덱스·조회 전용 항목의 정합성, 트랜잭션 경계, 타입 변환과 실제 저장 어댑터가 검증된 뒤 테이블을 생성한다.

## 구현과 전환 순서

1. 각 원본 항목의 변환 규칙과 필수 필드, 키·인덱스, 조회용 항목을 코드 기준으로 확정한다. 운영 데이터에서 사용할 수 없는 값은 임의로 복원하지 않는다.
2. 개발용 16개 테이블과 권한, 저장 어댑터 및 기존 API의 트랜잭션을 구현한다. 각 환경의 테이블 이름을 설정으로 분리한다.
3. 현 DynamoDB에서 대상 테이블로 복사하는 도구를 작성한다. DynamoDB 원본의 페이지 전체를 확인하고 각 항목을 조건부로 기록하며, 재시도와 중단 후 재개 및 전체 필드 대조를 검증한다.
4. 개발 테이블의 가상 데이터로 기존·전환 후 ID, 비밀번호, 유효 세션, 동시 요청, 채팅, 게시판, 관리자 통계·오류 기록과 장애 복구를 시험한다.
5. 운영 전환 전 신규 쓰기를 중단하고 최신 원본을 백업한다. 복사·전체 대조에 성공한 경우에만 새 설정으로 서비스한다. 새 테이블에서 쓰기를 받은 뒤에는 원본 테이블만 다시 켜지 않고 변경분을 먼저 보존한다.

운영 리소스 생성·IAM 정책·쓰기 중단과 배포는 실제 설정과 명령을 확정한 후 진행한다. 이 문서는 매핑 초안이며 이전이나 배포 완료 기록이 아니다.
