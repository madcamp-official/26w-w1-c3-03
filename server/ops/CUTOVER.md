# DynamoDB 운영 전환 기록

2027-01-01 firecamp의 운영 저장소를 시드니 `flowcat-chat-prod`로 전환했다. [배포 커밋 8905c43](https://github.com/madcamp-official/26w-w1-c3-03/actions/runs/53145823784)에서 SSM 명령 `736491f7-6537-42f3-ab0c-6b5db278ef43`이 종료 코드 0으로 완료됐다.

| 검증 대상 | 결과 |
|---|---|
| 최종 스냅샷 | EC2의 `/var/lib/flowcat-cutover-8905c43/final.sqlite` |
| SHA-256 | `71b8c49eb8af7c95d193f072760fc9f4d81882160e1e62073e11fc50cf3aaa52` |
| 전수 대조 | 원본 17개 테이블에서 변환한 1,979개 항목 일치. 회원 9명, 방 182개, 메시지 1,173개, 게시글 1개 포함 |
| 서비스 재개 | 미만료 세션 보존. 첫 연결 실패 후 재시도에서 상태·게시판 API와 운영 프로세스의 DynamoDB 설정 확인 |

2027-01-02 운영 테이블 조회에서 ACTIVE, 이전 마커 COMPLETE, 최종 스냅샷 해시 일치를 확인했다. 복구 시에는 [전환 후 복구 절차](./ROLLBACK.md)를 따른다. 아래는 전환 당시의 계획과 실행 이력이다.

## 완료한 구현

- DB_DRIVER=sqlite|dynamodb 선택, 잘못된 DynamoDB 설정·스키마는 시작 단계에서 거절한다.
- 회원·세션·권한, 도감·업적, 대화, 관리자 통계·오류 기록을 저장 모듈로 분리했다.
- 방별 Promise 순서로 생성 → 메시지 → 종료를 처리한다. 비동기 저장 전후에 연결·소속·만료를 검사한다.
- 저장 장애 시 유효한 방의 채팅은 계속하는 기존 정책을 유지한다. 실패를 안전한 코드로 기록한다.
- SQLite backup API → 고정 checksum·기준 시각 → 조건부 적재 → 전체 항목 대조 → 완료 마커 순서로 이전한다.

## 1. 운영 환경 조사

대상 프로젝트 489501678434, 시드니 ap-southeast-2, EC2 i-0e9e7e483b100a936(firecamp) 한 대다.

[inspect-production.py](./inspect-production.py)는 실행 중인 서버의 PID·Node·작업 경로·커밋, 허용한 DB 설정, DB 크기·WAL·스키마·테이블별 행 수·무결성, systemd/PM2 여부와 /healthz 상태를 확인한다. 회원·대화 내용·비밀번호 해시·세션·전체 환경변수는 출력하지 않는다. 설정 변경·프로세스 중지·백업·데이터 이전은 하지 않는다.

SSM 실행 계획: AWS-RunShellScript 버전 1, InstanceIds=[i-0e9e7e483b100a936], commands에는 위 스크립트의 전체 본문을 Python heredoc으로 전달, workingDirectory=/tmp, executionTimeout=120초, TimeoutSeconds=600초, MaxConcurrency=1, MaxErrors=0. 정확한 파라미터와 명령 본문은 별도 접근 제한 검토 폴더의 ssm-inspection.json에 고정한다. 명령 승인 이후 스크립트를 바꾸면 재검토한다.

SSM 스킬은 진단 명령도 root 권한의 SendCommand로 분류하므로, 이 정확한 계획의 승인 후에만 실행한다. 실제 운영 경로·서비스 관리 방식이 확인되기 전에는 추정한 stop/restart 명령을 보내지 않는다.

## 2. 운영 리소스·배포 준비

운영 테이블 후보는 flowcat-chat-prod, 문자열 PK/SK, PAY_PER_REQUEST, 삭제 보호, ttlExpiresAt TTL이다. PITR을 권고하며 비용과 복구 기간을 함께 확정한다. 현재 FREE 플랜이며 무료 제공이나 무과금을 보장하지 않는다. AWS Settings > Billing에서 사용량·크레딧을 확인한다.

기존 flowcat-chat-dev는 직접 생성한 리소스다. 같은 이름으로 CloudFormation 생성 템플릿을 실행하지 않는다. prod는 관리 방식도 먼저 확정한다.

현재 EC2 역할 flowcat-firecamp-dynamodb-dev에는 개발 테이블 ARN만 허용돼 있다. 운영 테이블을 읽고 쓸 권한은 아직 없다. 운영 ARN에 필요한 8개 DynamoDB 작업만 추가하는 정확한 IAM 변경안을 별도로 검토한다. Scan·CreateTable·DeleteTable은 앱 역할에 주지 않는다. 장기 액세스 키 대신 인스턴스 역할을 사용한다.

배포 의존성은 루트 npm ci와 별도로 다음 명령이 필요하다.

```bash
npm ci --prefix server --omit=dev --no-audit --no-fund
```

공용 .github/workflows/deploy.yml에 대한 [패치](./deploy-dynamodb.patch)는 CI와 EC2의 서버 의존성 설치 두 곳만 추가한다. 사용자 승인 후 로컬 워크플로에 적용했다. 원격 저장소 게시·실제 배포는 별도 작업이며, 프론트 요청 형식은 유지한다.

## 3. 쓰기 중단·최종 백업

1. 배포 중복 실행을 막고 실제 배포 커밋·환경 설정·기존 서비스 재시작 명령을 기록한다.
2. 프록시 또는 검증된 유지보수 경로로 신규 HTTP 쓰기와 Socket.IO 접속을 막는다. 현재 .campfire-drain은 새 매칭만 막으므로 최종 백업의 쓰기 차단으로 사용하지 않는다.
3. 기존 방을 제한 시간 동안 정리하고 실제 서비스 관리자로 앱을 중지한다. 자동 재시작이 중지를 취소하지 않는지 확인한다.
4. 원본을 남겨 두고 제한된 경로에 SQLite backup API 스냅샷을 만든다. 파일 권한 600, 상위 폴더 700, Git 제외를 확인한다. 서비스가 멈췄고 파일 내용이 변하지 않는 상태를 유지한다.
5. 기준 시각·checksum·행 수를 manifest에 고정한다. 세션 정책은 기본 재로그인 또는 --preserve-sessions 중 하나로 확정한다. 본 구현은 두 경로를 지원한다.

## 4. 이전·검증·재개

[DYNAMODB.md](../DYNAMODB.md)의 14절 명령을 실제 조사 결과의 절대 경로·기준 시각·checksum에 맞춰 고정한다. 드라이런이 허용한 16테이블·컬럼과 다르거나 무결성·비밀번호 Binary·도감·업적 검사가 실패하면 전환하지 않는다.

이전 도구는 원본을 읽기 전용으로 연다. 새 테이블의 SYSTEM/MIGRATION 잠금에 checksum·기준 시각·세션 정책을 남긴다. 같은 입력은 검증 후 재개하고 다른 기존 데이터를 덮어쓰지 않는다. 모든 대상 항목 대조 후에만 SYSTEM/SCHEMA 완료 마커를 만든다. expired TTL 항목의 이미 삭제된 상태만 예외로 인정한다.

검증 완료 후 DB_DRIVER=dynamodb, AWS_REGION=ap-southeast-2, DYNAMODB_TABLE_NAME=flowcat-chat-prod로 설정한다. AWS_PROFILE이나 액세스 키를 EC2 환경에 넣지 않는다. 유지보수 차단 상태에서 서비스를 시작하고 /healthz, 회원·도감·업적·관리자, 두 소켓의 메시지 격리·종료 후 보존을 확인한다. 이 단계의 테스트 쓰기도 운영 쓰기이므로 검토 대상에 포함한다.

모든 확인 후 차단을 해제한다. 초기 오류·지연과 AWS 사용량을 관찰한다. 원본·백업·manifest는 승인한 기간 보존하고 대화·회원 데이터를 임의 삭제하지 않는다.

## 5. 실패·복구

- 쓰기 재개 전: 차단을 유지하고 기존 커밋·SQLite 설정으로 복귀해 health를 확인한다. 원본 DB를 덮어쓰지 않는다.
- 적재 중 실패: 같은 원본 hash·기준 시각·세션 정책으로만 재개한다. 완료 마커가 없으면 DynamoDB 서버가 시작되지 않는다.
- DynamoDB 새 쓰기 이후: 드라이버만 SQLite로 되돌리지 않는다. 다시 쓰기를 막고 신규 변경을 보존·반영하거나 DynamoDB를 복구한다. 세션 취소·비밀번호·권한 변경까지 포함한다.
- 테스트 항목은 TEST#UUID# 네임스페이스의 본인 기록만 정리한다. 이미 생성한 개발 테이블·역할은 유지한다. 운영 리소스 삭제·비용 정리는 별도 선택 사항이다.

구체적인 Git 복원 명령과 배포 실패 시 순서는 [ROLLBACK.md](./ROLLBACK.md)를 따른다.

## 6. 승인된 사전 점검 실행 결과

2027-01-01, 명령 ID 7b3d1488-0638-464b-a8f1-ea8144e8b003. 승인한 AWS-RunShellScript 버전 1·대상 한 대·동시 1·오류 0·실행 제한 120초의 명령을 그대로 실행했다. SSM 결과 Success, 종료 코드 0, /healthz 200이다.

- 운영 작업 경로: /home/ubuntu/campfire
- 프로세스: campfire.service(systemd), Node.js v24.24.0, PORT=3000
- SQLite 경로: /home/ubuntu/campfire/server/data/campfire.sqlite
- DB 본체와 WAL 모두 존재한다. quick_check 정상, 외래키 위반 0.
- 운영 커밋: ca778c2cf5effde2dd08990f47c420f48406d31c. 점검 당시 tracked 파일 변경 없음.
- 예상 16개 외에 테이블 1개가 있어 schemaSupported=false다. 승인된 점검은 추가 테이블의 이름·본문을 출력하지 않았으므로 실제 이름·행 수는 아직 확인하지 않았다.

로컬에 있는 해당 운영 커밋의 schema.sql에는 board_entries가 추가돼 있다. 이는 운영 DB의 추가 테이블과 일치할 가능성을 설명하는 코드상의 근거이며, 실제 DB에서 이름을 확인한 결과는 아니다. 운영 코드에도 community.mjs와 다른 변경이 있으므로 현재 main과 기능·스키마를 다시 맞추고 게시판 데이터의 이전·검증 범위를 추가한 후 실제 전환해야 한다. 알 수 없는 테이블을 무시하는 우회는 넣지 않는다.

후속 보완으로 게시판의 공통 저장 인터페이스·DynamoDB 저장·기존 글/댓글 이전과 검증을 구현했다. 상세 계약·키·검증은 [BOARD-DYNAMODB.md](./BOARD-DYNAMODB.md)를 따른다. 이후 운영 원본의 추가 테이블 확인·사전 백업을 완료했으며, 실제 적재와 서비스 전환은 아직 실행하지 않았다.

이번 실행은 점검과 로컬 배포 파일 패치 적용까지다. 운영 DB 이전, 설정 변경, 서비스 중지·재시작, prod 테이블 생성·IAM 수정은 하지 않았다. 로컬 서버 의존성 설치와 일반 테스트 132개는 통과했다(AWS 전용 2개는 별도 실행 대상).

## 7. 운영 게시판 사전 백업 확인

커밋 5eccb3d873c8cb9a886a160abfb00b4945c4c71c를 만든 후 승인된 백업 명령을 실행했다. SSM 명령 ID는 2934833d-2252-4be5-9dff-7e78deb71f65이며 Success·종료 코드 0이다.

- 스냅샷: /var/tmp/flowcat-board-preflight-2837447e3c364fac86fca38b915f08f3/source.sqlite
- SHA256: f31ca383ba3431a091627bd7d8cff3e97d98d4056f5dabba6c70adde055f6367
- 전체 17테이블·게시판 8컬럼 확인, DB 무결성 정상
- 게시글 1개·댓글 0개·최대 ID 1·잘못된 부모 참조 0
- 원본 서비스 중지·재시작이나 DynamoDB 쓰기는 수행하지 않음

이것은 쓰기를 멈추지 않고 만든 조사 시점의 일관된 백업이다. 최종 전환 때에는 전체 쓰기를 중단하고 새 스냅샷을 만들어야 한다. 이전 실행 결과와 혼동하지 않는다.

## 8. 운영 백업 드라이런

사전 스냅샷 드라이런은 SSM 명령 `bce82ceb-3584-403c-8cd9-6545983a9fdb`로 성공했다. 세션을 제외한 계획 항목은 1,971개였다. 최종 적재에는 서비스 중지 후 새로 만든 스냅샷과 미만료 세션 보존 옵션을 사용했다.
