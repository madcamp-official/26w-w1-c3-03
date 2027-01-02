# 운영용 분리 테이블 준비

2027-01-02 시드니(ap-southeast-2)에 운영용 분리 테이블 22개를 만들고 firecamp 역할에 접근 권한을 추가했다. 같은 날 17:03에 서비스를 멈추고 데이터를 옮긴 뒤 17:10에 분리 저장소로 다시 시작했다.

## 전환 기록

| 항목 | 값 |
|---|---|
| 기준 시각 | 1798877022282 (2027-01-02 17:03:42 KST) |
| digest | e29e5eec06baca6dfb99f9cca14b6d1ab5fef04511c764d8ab198ac2e71ce40c |
| 저장한 항목 | 934개. 전수 대조 통과 |
| 메시지 | 본문 1,212개는 옮기지 않고 건수만 보존 |

설정은 `/etc/systemd/system/campfire.service.d/zz-split.conf`에서 `DB_DRIVER=dynamodb-split`, `DYNAMODB_SPLIT_ENV=prod`로 덮어쓴다. 원래 서비스 정의에는 `DB_DRIVER=dynamodb`가 남아 있다. 이 파일을 지우면 기존 테이블을 쓰게 되므로 아래 되돌리기 절차 없이 지우지 않는다.

기존 테이블 `flowcat-chat-prod`와 과거 채팅 본문은 삭제하지 않았다.

처음 21개를 만든 뒤 게임 랭킹용 `flowcat-game-scores-prod`와 그 권한을 추가했다.

**아직 운영에 없는 테이블:** 미니게임 통계용 `flowcat-game-plays-prod`. 이 테이블을 쓰는 코드를 main에 병합하기 전에 `apply`로 만들고 `policy`의 출력으로 EC2 정책을 갱신한다. 서버는 시작할 때 모든 테이블을 검사하므로 먼저 배포하면 시작되지 않는다. 되돌리기 도구도 이 테이블이 있어야 실행된다. [GAME-PLAYS.md](../GAME-PLAYS.md)의 배포 순서를 따른다.

## 테이블

이름은 `flowcat-<이름>-prod`이고 키는 [개발 테이블](./SPLIT-TABLE-KEYS.md)과 같다.

| 설정 | 값 |
|---|---|
| 용량 | PAY_PER_REQUEST |
| 삭제 보호 | 활성화 |
| 시점 복구 | 활성화, 35일 |
| 암호화 | 서비스 기본 AWS 소유 키 |
| TTL | `ttlExpiresAt`. sessions, album_encounters, board_entries, client_errors, album_error_details만 활성화 |

`board_entries`에서 TTL 속성이 있는 항목은 작성 횟수 제한 기록뿐이다. 게시글과 댓글은 만료되지 않는다.

## EC2 권한

역할 `flowcat-firecamp-dynamodb-dev`에 인라인 정책 `FlowcatDynamoDBSplitProdAccess`를 추가했다. 기존 정책 2개와 역할 연결은 바꾸지 않았다.

- 작업은 분리 저장소 코드가 사용하는 9개로 제한한다. 기존 정책보다 `Scan`이 많다. 목록·통계·관리자 조회에 필요하다.
- 리소스는 22개 테이블의 ARN을 하나씩 적는다. `flowcat-*-prod`로 적으면 `flowcat-chat-prod`의 `Scan`까지 허용된다.
- HTTPS 요청만 허용한다. 테이블 생성·삭제·설정 변경은 허용하지 않는다.

## 도구

프로젝트 루트에서 PowerShell로 실행한다. `plan`과 `verify`는 조회만 한다. `apply`는 없는 테이블만 만들고, 기존 테이블의 키나 보호 설정이 다르면 중단한다. `policy`는 정책 문서를 출력하며 역할에 붙이지 않는다.

```powershell
$env:AWS_PROFILE = "flowcat"
$env:AWS_REGION = "ap-southeast-2"
node server/db/dynamodb/prepare-split-production.mjs --action verify --expected-project $project
```

## 전환 전에 확인한 내용

- 이전 도구와 서버는 운영용 분리 테이블을 지원한다. 서버는 `DYNAMODB_SPLIT_ENV=prod`일 때 운영 원본의 이전 완료 표시를 확인하고, 없으면 시작하지 않는다.
- 2027-01-02 서비스 운영 중에 실행한 읽기 전용 계획은 모든 집계·관계 검사를 통과했다. 메시지 1,212개는 본문 없이 건수로 보존된다.
- 분리 저장소와 이전 도구는 다트·요트 다이스 랭킹을 지원한다. 2027-01-02 랭킹 기록 1개를 포함한 운영 데이터로 읽기 전용 계획이 통과했다.
- 이전 전에는 운영용 분리 테이블에 쓰지 않는다. 이전 도구는 대상이 비어 있어야 시작한다.

## 최종 이전과 전환 순서

이전한 뒤 기존 테이블에 쓰기가 생기면 사본이 오래된 데이터가 된다. 이전과 전환은 서비스를 멈춘 한 번의 작업 시간에 이어서 한다.

1. 분리 저장소 코드를 main에 병합해 먼저 배포한다. 설정은 `DB_DRIVER=dynamodb`로 유지한다. 이때부터 새 채팅 본문은 저장되지 않는다.
2. 팀원과 정한 시간에 배포를 막고 `campfire.service`를 중지한다. 기존 테이블에 새 쓰기가 없는지 확인한다.
3. 기준 시각을 고정해 `plan`을 실행하고, 출력된 digest로 `apply`와 `verify`를 실행한다.
4. 통과하면 `DB_DRIVER=dynamodb-split`, `DYNAMODB_SPLIT_ENV=prod`로 바꾸고 서비스를 시작한다. 실패하면 기존 설정으로 다시 시작한다.
5. 로그인·게시판·채팅·관리자 통계를 확인한다.

```powershell
$ref = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
node server/db/dynamodb/migrate-to-split.mjs --source flowcat-chat-prod --reference-time $ref
node server/db/dynamodb/migrate-to-split.mjs --source flowcat-chat-prod --reference-time $ref --action apply --expected-project $project --confirm-plan $digest --quiesced
node server/db/dynamodb/migrate-to-split.mjs --source flowcat-chat-prod --reference-time $ref --action verify --expected-project $project
```

## 되돌리기

상황에 따라 방법이 다르다. 어느 경우든 기존 테이블의 과거 채팅 본문은 읽거나 바꾸지 않는다.

| 시점 | 방법 |
|---|---|
| 전환 전, 또는 이전이 실패했을 때 | 설정을 `DB_DRIVER=dynamodb`로 두고 서비스를 다시 시작한다. 기존 테이블은 바뀌지 않았다. |
| 전환했지만 보존할 새 데이터가 없을 때 | 서비스를 중지하고 `DB_DRIVER=dynamodb`로 바꿔 시작한다. 분리 테이블에만 쌓인 내용은 버려진다. |
| 전환 후 새 데이터가 쌓였을 때 | 아래 순서로 새 데이터를 기존 테이블에 옮긴 뒤 시작한다. |

### 새 데이터를 보존하며 되돌리는 순서

1. 팀원에게 main 병합을 멈추게 하고 `campfire.service`를 중지한다. 배포가 실행되면 서버가 다시 켜진다.
2. 기준 시각을 고정해 `plan`을 실행한다. 조회만 한다. 추가·수정·삭제 건수를 종류별로 확인한다.
3. 출력된 digest로 `apply`를 실행한다. 중간에 실패하면 서비스를 켜지 말고 같은 명령을 다시 실행한다. digest가 달라졌다면 `plan`부터 다시 한다.
4. `verify`를 실행한다. 기존 서버를 켜기 전에만 쓸 수 있다.
5. `zz-split.conf`를 지우고 `sudo systemctl daemon-reload`를 실행한 뒤 서비스를 시작한다. 로그인·게시판·채팅·랭킹을 확인한다.

```powershell
$ref = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
node server/db/dynamodb/rollback-to-single.mjs --table flowcat-chat-prod --reference-time $ref
node server/db/dynamodb/rollback-to-single.mjs --table flowcat-chat-prod --reference-time $ref --action apply --expected-project $project --confirm-plan $digest --quiesced
node server/db/dynamodb/rollback-to-single.mjs --table flowcat-chat-prod --reference-time $ref --action verify --expected-project $project
```

### 도구가 지키는 것

- 쓰기 전에 결과를 다시 분리 구조로 변환해 본다. 분리 테이블의 유효한 데이터와 하나라도 다르면 쓰지 않는다.
- `apply`가 시작되면 이전 완료 표시를 `ROLLING_BACK`으로 바꾼다. 이때부터 분리 저장소로는 서버가 시작되지 않는다.
- 끝나면 `ROLLED_BACK`으로 표시하고 다시 실행하지 못하게 한다. 기존 서버가 그 뒤에 저장한 데이터를 덮어쓰지 않기 위해서다.
- 전환 후 기존 테이블에 새로 저장된 시각이 보이면 중단한다. 시각이 남지 않는 변경(글 수정, 이모지, 로그아웃)은 찾지 못하므로, 전환 후에는 기존 서버를 켜지 않는다.
- 전환 후 로그아웃한 세션과 삭제한 글은 기존 테이블에서도 삭제한다. 중단된 글 삭제는 완료된 것으로 처리한다.
- 종료되지 않은 방은 `INTERRUPTED`로 저장한다.

되돌린 뒤 다시 전환하려면 운영용 분리 테이블을 비워야 한다. 데이터를 삭제하는 작업이므로 따로 결정한다.

전환 전에 추가한 권한까지 없애려면 정책 `FlowcatDynamoDBSplitProdAccess`를 제거한다.
