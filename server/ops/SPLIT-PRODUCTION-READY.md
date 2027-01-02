# 운영용 분리 테이블 준비

2027-01-02 시드니(ap-southeast-2)에 운영용 분리 테이블 21개를 만들고 firecamp 역할에 접근 권한을 추가했다. 데이터 이전과 서버 전환은 하지 않았다. 운영 서버는 계속 `flowcat-chat-prod`를 사용한다.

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
- 리소스는 21개 테이블의 ARN을 하나씩 적는다. `flowcat-*-prod`로 적으면 `flowcat-chat-prod`의 `Scan`까지 허용된다.
- HTTPS 요청만 허용한다. 테이블 생성·삭제·설정 변경은 허용하지 않는다.

## 도구

프로젝트 루트에서 PowerShell로 실행한다. `plan`과 `verify`는 조회만 한다. `apply`는 없는 테이블만 만들고, 기존 테이블의 키나 보호 설정이 다르면 중단한다. `policy`는 정책 문서를 출력하며 역할에 붙이지 않는다.

```powershell
$env:AWS_PROFILE = "flowcat"
$env:AWS_REGION = "ap-southeast-2"
node server/db/dynamodb/prepare-split-production.mjs --action verify --expected-project $project
```

## 전환 전에 남은 작업

1. 서버와 이전 도구는 아직 개발용 분리 테이블만 허용한다. 운영 테이블을 선택하는 설정과 이전 완료 표시 확인을 추가한다.
2. 운영 데이터로 읽기 전용 이전 계획을 실행해 집계 불일치를 확인한다.
3. 이전 전에는 운영용 분리 테이블에 쓰지 않는다. 이전 도구는 대상이 비어 있어야 시작한다.

## 되돌리기

전환 전에는 추가한 정책 `FlowcatDynamoDBSplitProdAccess`만 제거하면 이전 권한 상태로 돌아간다. 테이블은 비어 있는지 확인하고 삭제 보호를 해제한 뒤 삭제한다. 전환 후에는 새 데이터가 있으므로 이 절차를 쓰지 않는다.
