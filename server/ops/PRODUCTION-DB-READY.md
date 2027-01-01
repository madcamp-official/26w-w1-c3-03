# 운영 DB 준비 실행안

로컬 시범 운영 요청은 취소됐다. 해당 작업에서 추가했던 DynamoDB Local endpoint 설정과 테스트 변경은 되돌렸으며 실행 중인 로컬 컨테이너는 없다. 내려받은 DynamoDB Local 이미지는 캐시에만 남아 있다. 기존 커밋·운영 데이터에는 영향이 없다.

## 생성 전 확인한 상태

- 프로젝트 489501678434, 리전 ap-southeast-2(시드니). FREE 플랜 ACTIVE.
- DynamoDB에는 flowcat-chat-dev만 있으며 운영 테이블은 아직 없다.
- firecamp i-0e9e7e483b100a936는 실행 중이다. 인스턴스 프로필은 flowcat-firecamp-dynamodb-dev다.
- 역할의 인라인 정책은 FlowcatDynamoDBDevAccess 하나이며 개발 테이블 ARN 하나에만 8개 작업을 허용한다. 관리형 정책과 권한 경계는 없다.
- 실제 운영 백업 드라이런은 Success·종료 코드 0. SSM 명령 ID bce82ceb-3584-403c-8cd9-6545983a9fdb, 백업 해시 보존, 변환 대상 1,971개. 실제 적재·서비스 전환은 수행하지 않았다.

## 적용할 설정

| 대상 | 설정 |
|---|---|
| 테이블 | flowcat-chat-prod, 시드니 |
| 키 | PK 문자열 HASH, SK 문자열 RANGE |
| 용량 | PAY_PER_REQUEST |
| 삭제 보호 | 활성화 |
| TTL | ttlExpiresAt 활성화 |
| 시점 복구 | PITR 활성화, 복구 기간 35일 |
| 암호화 | 서비스 기본 AWS 소유 키 사용, 별도 고객 KMS 키 생성 없음 |
| 앱 역할 | 기존 flowcat-firecamp-dynamodb-dev 유지 |
| 새 인라인 정책 | FlowcatDynamoDBProdAccess |

TTL은 해당 속성이 있는 세션·중복 방지·오류 기록 등에만 적용된다. 채팅방·메시지·게시글·댓글에는 TTL을 추가하지 않는다. 온디맨드 요청·저장·복구 기능에 따른 비용이 발생할 수 있으며, 무료 사용을 보장하지 않는다. AWS Settings > Billing에서 사용량과 크레딧을 확인한다.

## 정책 생성과 검증

IAM Policy Autopilot 0.5.0으로 실제 런타임 SDK 파일 server/db/dynamodb/client.mjs를 분석했다. 명령은 다음과 같다. source 경로는 실제 프로젝트 절대 경로로 지정했다.

```text
uvx iam-policy-autopilot@latest generate-policies ABSOLUTE_CLIENT_MJS --language javascript --region ap-southeast-2 --account 489501678434 --service-hints dynamodb --pretty
```

원본 생성 결과에는 넓은 테이블·KMS 리소스와 복제 관련 권한도 포함돼 있었다. 이 결과를 그대로 부착하지 않는다. 기존 개발 정책과 생성 결과에 공통으로 있는 실제 사용 8개 작업으로 좁히고, 리소스를 운영 테이블 ARN 하나로 고정하고 HTTPS 조건을 추가했다. 개발 정책은 바꾸지 않고 운영 정책을 별도로 추가한다.

최종 정책은 다음과 같다. IAM Access Analyzer ValidatePolicy 결과 findings 0개를 확인했다.

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Sid": "FlowcatProductionTableOnly",
    "Effect": "Allow",
    "Action": [
      "dynamodb:BatchGetItem", "dynamodb:ConditionCheckItem", "dynamodb:DeleteItem",
      "dynamodb:DescribeTable", "dynamodb:GetItem", "dynamodb:PutItem",
      "dynamodb:Query", "dynamodb:UpdateItem"
    ],
    "Resource": "arn:aws:dynamodb:ap-southeast-2:489501678434:table/flowcat-chat-prod",
    "Condition": {"Bool": {"aws:SecureTransport": "true"}}
  }]
}
```

단일 리소스별 SimulateCustomPolicy 검사에서 운영 ARN의 8개 작업 허용, Scan·CreateTable·DeleteTable 거부, 다른 테이블 접근 거부, 비 HTTPS 접근 거부를 확인했다. 이는 생성 정책의 시뮬레이션이다. 부착 후에는 실제 역할·테이블 상태와 접근도 별도로 확인한다.

## 실행 순서와 승인 범위

정확한 API 파라미터는 접근 제한 검토 폴더의 prod-db-preparation-plan.json에 고정했다.

1. 프로젝트·리전·기존 역할 연결을 다시 확인하고, 같은 이름의 운영 테이블·운영 정책이 이미 생겼으면 덮어쓰지 않고 중단한다.
2. CreateTable: flowcat-chat-prod, PK/SK, PAY_PER_REQUEST, 삭제 보호 활성화.
3. ACTIVE 확인 후 UpdateTimeToLive: ttlExpiresAt 활성화.
4. UpdateContinuousBackups: PITR 활성화, RecoveryPeriodInDays=35.
5. PutRolePolicy: flowcat-firecamp-dynamodb-dev에 FlowcatDynamoDBProdAccess를 새로 추가.
6. DescribeTable·DescribeTimeToLive·DescribeContinuousBackups·GetRolePolicy로 결과를 확인한다.

기존 개발 정책·인스턴스 프로필·역할 신뢰 정책은 유지한다. 이 단계는 테이블과 권한 준비까지만 수행한다. 데이터 적재·운영 앱 설정 변경·재시작·배포는 하지 않는다. CloudFormation 생성 템플릿으로 기존 테이블을 다시 생성하지 않는다.

## 적용 결과

2027-01-01 사용자 승인 후 시드니에 운영 테이블을 생성했다. DescribeTable로 ACTIVE·PAY_PER_REQUEST·삭제 보호·문자열 PK/SK를, DescribeTimeToLive로 ttlExpiresAt ENABLED를, DescribeContinuousBackups로 PITR ENABLED 및 35일을 확인했다. 운영 테이블 ID는 bbb8ec1e-2275-44aa-a40f-05172a1b5ccf다.

GetRolePolicy로 FlowcatDynamoDBProdAccess의 운영 ARN·8개 작업·HTTPS 조건을 대조했다. ListRolePolicies와 GetInstanceProfile에서 개발 정책과 기존 역할 연결도 확인했다. 이후 운영 테이블의 일관된 COUNT 조회 결과는 0건이었다. 이 시점에는 운영 앱이 SQLite를 사용한다.

## 감사 추적 확인의 한계

시드니 DescribeTrails 결과 등록된 trail이 없었다. IAM 글로벌 이벤트 확인을 위한 us-east-1 조회는 관리형 SCP의 명시적 거부로 확인할 수 없었다. 따라서 장기 CloudTrail 추적이 활성화돼 있다고 주장하지 않는다. 이 확인 한계를 적용 승인 시 함께 알린다. 제한을 우회하거나 다른 리전에 리소스를 만들지 않는다.

## 복원

준비 단계에서 중단돼도 운영 SQLite 서비스와 원본은 그대로다. 개발 정책은 유지되므로 이번 운영 정책만 제거하는 별도 복원안을 만들 수 있다. 테이블은 새 쓰기가 없는지 먼저 확인해야 하며 삭제 보호 해제·정책 제거·테이블 삭제는 별도 검토 후 수행한다. 실제 적재 후에는 새 데이터를 보존하고 ROLLBACK.md의 절차를 따른다.
