# 운영 DynamoDB 복구와 배포 패치 복원

**운영 쓰기는 2027-01-01부터 DynamoDB가 받는다.** 장애가 발생하면 서비스 쓰기를 먼저 중단하고 장애 시점과 전환 이후 변경분을 확인한다. 데이터 복구가 필요하면 PITR로 새 테이블에 복원한 뒤 복구 시점 이후의 변경분을 대조한다. 새 테이블의 앱 권한·설정과 회원·채팅·게시판 데이터를 검증한 후 서비스를 재개한다.

EC2의 최종 SQLite 백업에는 전환 이후의 가입·대화·게시글과 세션 취소가 없다. SQLite로 복귀하려면 이 변경분까지 반영해야 한다. 백업 경로와 체크섬은 [전환 기록](./CUTOVER.md)에 있다.

## 전환 전 배포 패치의 범위와 기준점

이번에 바뀐 실행 설정은 로컬 .github/workflows/deploy.yml의 npm ci --prefix server 두 줄이다. Git 커밋·푸시·GitHub Actions 배포는 이번 작업에서 실행하지 않았다. 원격 점검은 읽기 전용이며 운영 DB를 이전하거나 서비스를 재시작하지 않았다. 따라서 지금 패치를 되돌리기 위해 운영 DB 백업을 복원할 필요는 없다.

로컬 패치 적용 직전 커밋은 ecae995다. 이 커밋은 백엔드 DynamoDB 구현을 포함한다. 운영 서버는 별도의 커밋 ca778c2cf5effde2dd08990f47c420f48406d31c에서 SQLite로 실행되고 있다. 두 커밋을 혼동해 운영 코드를 예전 브랜치 내용으로 강제 덮어쓰지 않는다.

## 1. 커밋하기 전, 배포 파일 두 줄만 되돌리기

프로젝트 루트에서 Git이 있는 터미널로 실행한다. 먼저 git diff로 다른 수정이 함께 있는지 확인한다.

```bash
git diff -- .github/workflows/deploy.yml
git apply --check --reverse server/ops/deploy-dynamodb.patch
git apply --reverse server/ops/deploy-dynamodb.patch
git diff -- .github/workflows/deploy.yml
```

check가 실패하면 중단하고 현재 변경과 패치 문맥을 비교한다. --force나 전체 git reset --hard로 우회하지 않는다. 역패치는 승인한 두 줄만 제거하고 다른 파일·DB는 건드리지 않는다. 이미 stage한 경우 staged 변경도 따로 확인하고 최종 원하는 버전을 다시 stage한다.

## 2. 커밋·공유한 뒤 되돌리기

권장 방식은 이번 배포 패치를 별도 커밋으로 만들고 문제가 생기면 그 커밋의 revert 커밋을 추가하는 것이다.

```bash
git log --oneline -10
# 아래 PATCH_COMMIT은 이번 배포 패치 커밋의 실제 SHA로 바꾼다.
git show PATCH_COMMIT
git revert PATCH_COMMIT
```

다른 변경이 섞인 커밋이면 revert가 그것도 취소하므로 먼저 내용을 검토한다. 충돌 시 의도한 복원만 남기고 해결하거나 git revert --abort로 취소한다. 기존 팀 작업을 되감는 강제 푸시는 사용하지 않는다. main에 revert 커밋이 반영돼 배포되면, 새 커밋으로 이전 동작을 복원한다.

현재 배포 워크플로는 git merge --ff-only를 사용하므로 오래된 SHA만 다시 지정하는 방식으로 되돌릴 수 없다. main에 새 revert 커밋을 만드는 것이 이 배포 흐름과 맞는다.

## 3. 배포 단계에서 문제가 생겼을 때

| 실패 지점 | 대응 |
|---|---|
| GitHub Actions의 설치·테스트·빌드 | 해당 단계가 EC2 배포 전에 있으므로 그 실행은 아직 EC2 배포를 수행하지 않았다. 실패 원인을 수정하거나 패치 revert 후 검사를 다시 수행한다. |
| EC2 의존성 설치 | 배포 로그에서 재시작 단계 도달 여부를 확인한다. 설치 실패만 보고 실행 중인 서비스도 중단됐다고 판단하지 않는다. Git HEAD가 바뀌었어도 실제 가동 버전은 이전 버전일 수 있다. |
| 서비스 재시작·health 검사 | 신규 쓰기를 제한하고 확인한 정상 코드·환경을 복구한 뒤 실제 서비스 관리자(campfire.service)로 재시작한다. 이 원격 변경은 별도 검토·승인 후 수행한다. |

실제 서버에 접속한 운영자가 상태를 확인하는 명령은 다음과 같다. 로컬 Windows에서 실행하는 명령은 아니다.

```bash
systemctl is-active campfire.service
curl --fail --max-time 5 http://127.0.0.1:3000/healthz
```

서비스가 active인 것과 저장소가 정상인 것은 구분해서 확인한다. DB 경로는 /home/ubuntu/campfire/server/data/campfire.sqlite이며 WAL도 함께 사용 중이다. Git 복원은 Git에서 제외한 DB를 복원하지 않는다. 실행 중인 SQLite 본체 파일 하나만 복사하거나 오래된 DB로 덮어쓰지 않는다.

## 4. 향후 실제 DynamoDB 전환에서 문제가 생겼을 때

전환 전에는 전체 쓰기를 멈추고 SQLite backup API로 일관된 최종 스냅샷을 만든다. 백업 SHA256·기준 시각·스키마·커밋·환경 설정을 고정하고 원본도 보존한다. 신규 매칭만 막는 .campfire-drain으로 가입·도감 등의 쓰기를 차단했다고 판단하지 않는다.

- 새 DynamoDB 쓰기 전: 쓰기 차단 상태에서 원본 SQLite·확인한 정상 코드·환경을 복구하고 health를 확인한다. 원본 DB가 그대로 정상이라면 굳이 백업으로 덮어쓰지 않는다.
- 적재 도중 중단: 동일한 snapshot SHA256·기준 시각·세션 정책으로만 재개한다. 검증·완료 마커가 없으면 DynamoDB 서버를 시작하지 않는다.
- **DynamoDB에 새 쓰기를 받은 후: DB_DRIVER만 sqlite로 바꾸지 않는다.** 이후 가입·대화·도감·업적·게시판·비밀번호·권한·세션 취소가 원본 SQLite에 없을 수 있다. 쓰기를 차단하고 신규 변경을 보존·대조해 반영하거나 DynamoDB를 복구한 후 서비스를 재개한다.

전환 전 조사에서 확인한 추가 테이블은 board_entries였으며, 최종 스냅샷과 전체 대조에 포함했다.
