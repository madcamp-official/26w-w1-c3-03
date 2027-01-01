# 운영 스냅샷 이전 드라이런

목적은 사전 백업이 현재 이전 도구로 변환 가능한지 확인하는 것이다. 운영 DB 적재나 서비스 저장소 전환은 수행하지 않는다.

## 대상과 입력

- 프로젝트 489501678434, 시드니 ap-southeast-2, firecamp i-0e9e7e483b100a936 한 대.
- 입력: /var/tmp/flowcat-board-preflight-2837447e3c364fac86fca38b915f08f3/source.sqlite
- 승인된 백업 해시: f31ca383ba3431a091627bd7d8cff3e97d98d4056f5dabba6c70adde055f6367
- 코드 기준: Git 커밋 5eccb3d873c8cb9a886a160abfb00b4945c4c71c의 필요한 8개 파일. 파일 목록·본문·개별 SHA256을 검토용 bundle JSON에 고정한다.

## 실행 방식

[준비 도구](./prepare-migration-dry-run.mjs)는 커밋에서 파일을 읽어 접근 제한 검토 폴더에 bundle·SSM plan·전체 command를 만든다. 파일이 이미 있으면 덮어쓰지 않는다. 준비만으로 AWS 명령을 보내지 않는다.

[원격 실행기](./migration-dry-run.py)는 백업 SHA256과 파일 목록·각 코드 해시를 확인하고 백업 옆의 새 dry-run-UUID 폴더에 파일을 풀어 놓는다. 운영 앱 디렉터리에는 파일을 쓰지 않는다. SDK 설치나 환경변수 변경 없이 /usr/bin/node로 migrate.mjs를 실행한다.

Node에 전달하는 옵션은 --source와 고정 --reference-time뿐이다. AWS 자격 증명을 환경에 전달하지 않는다. --apply·--verify를 사용하지 않고, 운영 DB에는 연결하지 않는다. 각 파일과 결과는 root만 접근 가능한 폴더에 둔다.

드라이런은 원본 스냅샷을 readOnly로 열어 무결성·컬럼·값·참조를 검사하고 대상 항목들을 메모리에서 계산한다. 출력은 테이블별 건수, 대상 항목 수, checksum, migrationId, 기준 시각 등 메타데이터로 제한한다. 회원·대화·게시글 내용은 출력하지 않는다. 실행 전후 백업 해시가 일치해야 성공이다.

이번 드라이런은 기존 CLI 기본값인 preserveSessions=false를 사용한다. 운영 전환의 최종 세션 보존 정책은 별도로 확정해야 한다.

## SSM 승인 범위

AWS-RunShellScript 버전 1, 해당 인스턴스 한 대, MaxConcurrency=1, MaxErrors=0, 실행 제한 120초, 전달 제한 600초, workingDirectory=/tmp. 전체 명령은 검토 폴더의 migration-dry-run-plan.json 및 migration-dry-run-command.txt에 들어 있다. 코드나 입력·기준 시각이 바뀌면 계획도 다시 고정한다. 이전 사전 백업 명령의 승인을 이 새 명령의 승인으로 재사용하지 않는다.

## 검증과 다음 작업

로컬 가상 SQLite 백업으로 8개 코드 파일의 독립 실행, 게시판 5개 항목 포함 변환, 원본 해시 보존, 잘못된 해시 거절을 확인했다. 이것은 운영 스냅샷 드라이런의 성공 증거가 아니다. 원격 실행 후 별도 결과를 확인한다.

운영 드라이런이 통과하면 prod 테이블의 생성·TTL·PITR·삭제 보호와 EC2 역할의 정확한 운영 ARN 권한을 준비·검토한다. 이어서 최신 main 병합·통합 테스트, 쓰기 중단·최종 백업·적재·전수 검증·서비스 전환 순으로 진행한다. 현재 운영 테이블과 IAM 권한은 변경하지 않았다.
