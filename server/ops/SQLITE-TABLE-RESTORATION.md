# SQLite 테이블 기준 DynamoDB 분리 검토

2027-01-02 기준 운영 데이터는 flowcat-chat-prod에 있다. 전환 이후의 변경도 여기에 저장되므로 과거 SQLite 백업만 사용해서 복원하면 최신 데이터가 빠진다.

## 목표

최신 단일 DynamoDB의 데이터를 [23개 분리 테이블](./SPLIT-TABLE-KEYS.md)로 옮긴다. 채팅 메시지는 본문 없이 방별 건수와 일별 집계만 보존한다.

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
| board_entries | BOARD#POST# / META 및 COMMENT# |
| admin_events | LOG#ADMIN / EVENT# |
| client_errors | LOG#CLIENT / SLOT# |
| album_error_details | client 오류 항목의 상세 정보 |
| server_events | LOG#SERVER / SLOT# |
| board_reactions | BOARD#POST# / REACTION#의 작성자별 이모지. 공개 집계와 대조한 후 이모지별 항목으로 분리 |
| board_photos | BOARD#POST# / PHOTO |
| board_reply_targets | BOARD_COMMENT의 replyTo. 원래 댓글이 이미 삭제됐어도 보존 |
| daily_words | DAILY#WORDS / 날짜 |
| daily_plays | DAILY#날짜 / PLAY# 및 ACCOUNT# 연결 항목 |

## 별도 보존·재구성해야 할 정보

- PROFILE의 authVersion, passwordVersion, sessionSetVersion은 현재 로그인 취소와 동시성 검증에 사용한다. 기존 컬럼만 복원하며 버리면 세션 무효화가 달라질 수 있다.
- 회원 목록과 게시판 목록은 원본 레코드에서 다시 계산한다. 업적은 출처별 합계와 기존 TOTALS, 게시판은 FEED와 반응 집계를 대조한다. 게시판 글 번호와 유효한 작성 제한 상태, 클라이언트·서버 오류 로그 번호는 이전한다.
- 이미 변환된 방·참여자의 legacy 키와 이후에 생성된 UUID를 그대로 쓴다. 이전 시점에 활성으로 남아 있는 방은 연결을 복구할 수 없으므로 `INTERRUPTED`로 기록한다. 시작·종료 시각은 원본 값을 보존한다.
- 만료된 세션과 TTL 항목은 물리적으로 삭제됐을 수 있다. 현재 유효한 상태를 기준으로 이전하고 없는 값을 만들어 내지 않는다.
- DynamoDB는 SQLite의 외래 키·트리거를 그대로 실행하지 않는다. 방 참여자·메시지·게시글의 참조 조건과 가입·로그인 활동 기록은 애플리케이션 검증과 조건부 트랜잭션으로 유지한다.
- 채팅 본문은 이전 대상에서 제외한다. 채팅 데이터와 회원 정보를 새로 연결하지 않는다.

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

## 읽기 전용 계획

프로젝트 루트에서 PowerShell로 실행한다. 결과에는 항목 유형별 수, 대상 테이블별 수, 메시지 건수와 계획 digest만 출력된다. 계정 해시·토큰·본문을 파일이나 콘솔에 기록하지 않는다.

```powershell
$env:AWS_PROFILE = "flowcat"
$env:AWS_REGION = "ap-southeast-2"
$ref = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
node server/db/dynamodb/migrate-to-split.mjs --source flowcat-chat-prod --reference-time $ref
```

도구는 모든 Scan 페이지를 읽되, 채팅 메시지에는 키·참여자 ID·전송 시각만 사용한다. 방별 레코드 개수와 이미 저장된 카운터를 일별 합계와 대조한다. 카운터와 레코드를 더할 때 또는 카운터에 레코드가 이미 포함된 것으로 해석할 때의 합계가 일별 집계와 일치해야 한다. 일별 집계에는 기존 값을 한 번만 복사한다.

## 개발 환경 이전과 검증

대상은 원본에 따라 정해진다. `flowcat-chat-dev`는 개발용, `flowcat-chat-prod`는 운영용 분리 테이블에만 쓴다. 테스트는 기존 데이터를 건드리지 않도록 임시 키 공간을 사용하며 종료 시 해당 키를 정리한다.

```powershell
$env:SPLIT_MIGRATION_INTEGRATION = "1"
node --test server/test/split-migration.integration.test.mjs
```

개발 데이터 자체를 옮길 때는 해당 원본과 대상의 쓰기를 중단하고 대상이 비어 있는지 확인한다. 위의 계획 명령에 `--source flowcat-chat-dev`를 사용해 기준 시각과 digest를 얻는다. 확인한 AWS 프로젝트 번호를 `$project`에, 계획의 digest를 `$digest`에 넣어 실행한다.

```powershell
node server/db/dynamodb/migrate-to-split.mjs --source flowcat-chat-dev --reference-time $ref --action apply --expected-project $project --confirm-plan $digest --quiesced
node server/db/dynamodb/migrate-to-split.mjs --source flowcat-chat-dev --reference-time $ref --action verify --expected-project $project
```

복사 도중 실패하면 쓰기를 재개하기 전에 같은 원본·기준 시각·digest로 다시 실행한다. 정확히 일치하는 항목은 재사용하고, 누락된 항목만 쓴다. 같은 키의 값이 다르거나 예상 외 항목이 있으면 중단한다. 완료 처리는 23개 테이블의 전체 필드와 초과·누락 항목을 대조하고 원본 계획을 다시 읽어 일치한 뒤에 한다. 원본 변경이나 TTL 정리로 계획이 달라졌다면 기존 진행 기록을 덮어쓰지 말고 고정된 원본과 새 대상을 준비한다.

## 운영 전환 전 확인

1. 운영용 테이블과 EC2 접근 권한, 검증 완료 표시를 서버 시작에 연결하는 설정을 준비한다.
2. 운영에서 신규 채팅 본문 저장을 중단하고 실제로 새 본문 항목이 생기지 않는지 확인한다. 전환 시 전체 쓰기를 멈추고 최종 이전에 사용할 원본을 고정한다. 강한 읽기를 사용한 Scan도 전체 스냅샷을 보장하지 않는다.
3. 최종 계획에서 채팅 본문 제외 건수, 방별 합계, 일별 합계와 비밀번호·세션·게시판 관계를 확인한다. 복사와 전수 대조가 끝난 뒤에만 서버를 전환한다. 새 테이블에 쓰기가 발생한 경우에는 이전 테이블로 되돌리기 전에 변경분을 보존할 절차가 필요하다.
4. 기존 운영 메시지 본문과 DynamoDB·EC2 SQLite 백업은 별도 범위로 확인한다. 이전 결과가 메시지나 백업의 삭제를 의미하지는 않는다.
