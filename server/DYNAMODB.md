# DynamoDB 전환 1단계: 테이블 설계

이번 단계에서는 시드니 리전(ap-southeast-2)의 테이블 구조, 생성 템플릿, 서버 권한을 준비한다. AWS 리소스를 생성하거나 기존 SQLite 데이터를 변경하지 않는다. 현재 서버의 실제 저장소는 여전히 SQLite이다. DynamoDB 저장 어댑터와 비동기 회원·채팅 연동은 다음 단계에서 구현한다.

> 아래 회원·세션 항목과 인증 응답 코드는 별도로 만든 인증 구현을 기준으로 작성한 초안이다. 현재 서버의 인증은 [API.md](./API.md)와 `db/schema.sql`의 accounts·sessions를 따르므로, 어댑터를 구현하기 전에 아이디·비밀번호 규칙과 식별자를 맞추고 도감·관리자 테이블의 설계를 추가해야 한다.

## 1. 기능과 목적

Node 서버에서 외부 DynamoDB에 회원·세션·방·참여자·메시지를 보존한다. 실시간 users Map, waitingQueue, rooms Map과 채팅 만료 판단은 Node 서버에 유지한다. 브라우저는 기존 HTTP·Socket.IO 서버를 이용하며 DynamoDB에 직접 접속하지 않는다.

| 설정 | 개발 | 운영 |
|---|---|---|
| AWS 리전 | ap-southeast-2 (시드니) | ap-southeast-2 (시드니) |
| 테이블 | flowcat-chat-dev | flowcat-chat-prod |
| 파티션 키 | PK, String | 동일 |
| 정렬 키 | SK, String | 동일 |
| 용량 모드 | PAY_PER_REQUEST | 동일 |
| TTL 속성 | ttlExpiresAt, 세션에만 사용 | 동일 |

테이블은 환경별로 하나씩 두고 항목의 PK/SK와 entityType으로 종류를 구분한다. 운영 데이터와 개발 테스트 데이터는 다른 테이블을 사용한다. 온디맨드 모드는 읽기·쓰기 요청량에 따른 과금 방식이며 무료 사용을 보장하는 설정은 아니다. [AWS 용량 모드](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/on-demand-capacity-mode.html)

## 2. 필요한 개념과 접근 패턴

PK는 함께 묶을 데이터의 키이고 SK는 그 안에서 항목을 구분하고 정렬하는 키다. SQL JOIN과 외래키 대신 애플리케이션이 관계를 검사하고 조건부 쓰기·트랜잭션으로 무결성을 보장한다. 목록 조회는 PK를 지정하는 Query를 사용하도록 설계하며 전체 테이블 Scan은 기본 흐름에 넣지 않는다.

| 항목 | PK | SK | 주요 내용 |
|---|---|---|---|
| 회원 | USER#userId | PROFILE | userId, loginId, passwordHash, createdAt, lastLoginAt |
| 로그인 ID 예약 | LOGIN#정규화한ID | UNIQUE | userId |
| 로그인 세션 | SESSION#토큰해시 | SESSION | userId, createdAt, expiresAt, ttlExpiresAt |
| 방 | ROOM#roomId | META | roomId, startedAt, endedAt, status |
| 방 참여자 | ROOM#roomId | PARTICIPANT#participantId | participantId, userId(회원일 때), clientIdHash, nickname |
| 메시지 | ROOM#roomId | MESSAGE#순번12자리#messageId | messageId, participantId, text, sentAt |

모든 항목에 entityType을 넣는다. 예를 들어 회원은 USER, 세션은 SESSION, 방은 ROOM이다. 회원·방·참여자·메시지의 신규 식별자는 UUID를 사용하는 방향으로 설계한다. SQLite의 기존 숫자 ID를 이전할 때는 매핑을 만들어 모든 참조를 함께 옮겨야 한다. 실제 API의 userId 타입과 기존 기록 이전은 저장 어댑터 전환 단계에서 함께 반영하며 이번 단계에서는 바꾸지 않는다.

| 작업 | 읽기·쓰기 방식 |
|---|---|
| ID로 회원 찾기 | LOGIN#id GetItem → USER#userId GetItem |
| 회원가입 | ID 예약과 회원 프로필을 하나의 TransactWriteItems로 생성 |
| 로그인 | 비밀번호 검증 후 세션 생성·최근 로그인 시각 갱신·이전 세션 취소를 한 트랜잭션으로 처리 |
| 세션 확인 | SESSION#hash GetItem 후 expiresAt 검사, 해당 회원 조회 |
| 매칭 기록 | 방 META와 참여자 2개를 한 트랜잭션으로 생성 |
| 메시지 저장 | 현재 방·발신 참여자 확인과 메시지 Put을 한 트랜잭션으로 처리 |
| 방 종료 | 방 META의 status와 endedAt 갱신. 메시지·참여자는 보존 |
| 향후 대화 조회 | 본인의 참여 여부 확인 후 ROOM#roomId와 MESSAGE# 접두사로 Query·페이지 처리 |

회원별 방 목록과 통계·추천·별점·업적은 아직 만들지 않는다. 해당 접근 패턴이 확정되면 별도 항목이나 인덱스를 추가한다. 현재 설계에는 GSI가 필요하지 않다. 기록 조회 API도 이번 단계에는 만들지 않는다.

## 3. 무결성과 비동기 처리 설계

- ID는 기존과 같이 영문·숫자·밑줄·하이픈 3~30자로 제한하고 trim·소문자 정규화한다. LOGIN#id에 attribute_not_exists(PK) 조건을 걸어 동시 중복 가입도 막는다.
- 비밀번호는 회원가입 시 8~128자이며 기존 scrypt 해시와 무작위 salt를 유지한다. 비밀번호 원문과 세션 토큰 원문은 저장하지 않는다.
- 방과 참여자 2개, 회원과 ID 예약처럼 함께 성공해야 하는 항목에는 TransactWriteItems를 사용한다. 단순 BatchWriteItem으로 대신하지 않는다. 트랜잭션은 모두 반영되거나 모두 실패한다. [AWS 트랜잭션](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html)
- 회원·로그인 ID·세션의 본 테이블 GetItem은 ConsistentRead=true로 읽어 가입 직후 조회와 세션 취소를 확인한다. 로그인 ID 매핑이 있다고 해도 회원 프로필이 없으면 인증을 성공시키지 않는다.
- 실제 AWS 호출은 비동기이므로 DB 응답을 기다린 뒤 연결 상태·현재 방·만료 여부를 다시 검사한다. 방 생성 중 퇴장, 저장 중 만료, 동시에 도착한 메시지는 방별 작업 순서와 종료 상태 검사로 처리한다. 방별 메시지 순번은 검증된 전송 요청 순서대로 부여하고 동일 키의 재시도는 중복 저장하지 않도록 한다.
- 게임 진행 중 채팅 시계가 멈추는 기존 동작을 유지한다. JavaScript Infinity는 DynamoDB 숫자로 저장하지 않는다. 만료 여부는 실제 서버 시계에서 판단하고, 필요하면 일시 정지 상태를 유한한 남은 시간과 별도 상태로 표현한다.
- 회원가입·로그인 저장 실패는 성공 응답으로 처리하지 않는다. 채팅 저장 실패 후 전달 여부는 기존 DB 실패 정책과 함께 어댑터 구현 단계에서 명시적으로 검증한다.
- 서버 재시작으로 메모리 방은 사라지더라도 DynamoDB의 방·참여자·메시지는 삭제하지 않는다. 이전 방 복구와 기록 조회는 별도 기능이다.

세션의 expiresAt은 기존 API와 같은 epoch 밀리초이다. ttlExpiresAt은 Math.ceil(expiresAt / 1000)으로 계산한 epoch 초이며 세션 항목에만 넣는다. DynamoDB TTL 삭제는 즉시 실행되지 않으므로 삭제 여부로 로그인 유효성을 판정하지 않고 서버가 expiresAt을 검사한다. 채팅방의 120초 종료에도 TTL을 사용하지 않는다. [AWS TTL](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html)

## 4. 실제 테이블 생성 템플릿

[db/dynamodb/table.cloudformation.json](./db/dynamodb/table.cloudformation.json)은 위의 PK/SK, 온디맨드 모드, 세션 TTL과 삭제 보호를 선언한다. 스택 삭제·테이블 교체 시에도 데이터를 보존하도록 Retain을 지정했다. 삭제 보호는 백업을 대신하지 않으며 운영 백업 설정은 별도로 결정한다.

AWS CLI가 설치되고 사용할 AWS 계정 인증이 준비된 환경에서 먼저 읽기 전용 검증을 실행한다.

```bash
aws cloudformation validate-template \
  --template-body file://server/db/dynamodb/table.cloudformation.json \
  --region ap-southeast-2
```

다음 명령은 실제 AWS 개발 테이블을 생성한다. 아직 실행하지 않았다.

```bash
aws cloudformation deploy \
  --template-file server/db/dynamodb/table.cloudformation.json \
  --stack-name flowcat-dynamodb-dev \
  --parameter-overrides Environment=dev \
  --region ap-southeast-2
```

AWS 콘솔에서는 시드니 리전을 선택한 뒤 CloudFormation에 같은 템플릿을 업로드할 수 있다. 운영 테이블은 스택 이름을 flowcat-dynamodb-prod, Environment를 prod로 지정한다. 이 템플릿은 IAM 역할·키를 만들지 않는다. [CloudFormation 테이블 명세](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-dynamodb-table.html)

생성 후 읽기 전용으로 키 구조와 TTL을 확인한다.

```bash
aws dynamodb describe-table --table-name flowcat-chat-dev --region ap-southeast-2
aws dynamodb describe-time-to-live --table-name flowcat-chat-dev --region ap-southeast-2
```

## 5. 서버 연결과 권한 준비

다음 단계의 AWS SDK v3 어댑터에서 사용할 설정 이름은 아래와 같다. 현재 SQLite 서버는 이 값만으로 DynamoDB로 전환되지 않는다.

```dotenv
AWS_REGION=ap-southeast-2
DYNAMODB_TABLE_NAME=flowcat-chat-dev
```

EC2에서는 서버 인스턴스에 IAM 역할을 부여하고 AWS SDK의 기본 자격 증명 탐색을 사용한다. 로컬에서는 AWS IAM Identity Center 등으로 인증된 AWS 프로필을 사용한다. 액세스 키를 프론트·Git·채팅에 전달하지 않는다. [AWS SDK 자격 증명](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/setting-credentials-node.html)

서버 역할에는 사용할 테이블 ARN 하나에 다음 권한만 부여하는 방향으로 준비한다. ARN은 생성 후 스택 출력 TableArn에서 확인한다. 테이블 생성·삭제 권한은 런타임 서버 역할에 넣지 않는다.

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": [
      "dynamodb:DescribeTable",
      "dynamodb:GetItem",
      "dynamodb:PutItem",
      "dynamodb:UpdateItem",
      "dynamodb:DeleteItem",
      "dynamodb:Query",
      "dynamodb:ConditionCheckItem"
    ],
    "Resource": "arn:aws:dynamodb:ap-southeast-2:YOUR_ACCOUNT_ID:table/flowcat-chat-dev"
  }]
}
```

YOUR_ACCOUNT_ID는 실제 계정 ID로 바꾼다. 운영 역할은 prod 테이블 ARN을 사용한다. 트랜잭션은 개별 PutItem·UpdateItem·DeleteItem·GetItem·ConditionCheckItem 권한으로 제어한다. [AWS 트랜잭션 IAM](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis-iam.html)

## 6. 다음 단계의 검증과 예외

| 검증 | 기대 결과 |
|---|---|
| AWS 연결 | 지정 리전의 테이블이 ACTIVE이고 PK/SK가 문자열로 확인됨 |
| 동시 중복 가입 | 한 계정만 생성되고 나머지는 409 |
| 가입·로그인·로그아웃 | 201 → 200·쿠키 → 내 정보 200 → 로그아웃 204 → 내 정보 401 |
| 삭제가 지연된 세션 | TTL 항목이 남아 있어도 expiresAt 이후 인증 거절 |
| 방 생성 도중 연결 해제 | 상대에게 잘못된 매칭 성공을 알리지 않고 메모리 상태 정리 |
| 메시지 저장 도중 만료·퇴장 | 응답 후 현재 방을 재검사해 이전 상대에게 전달하지 않음 |
| 동시 전송·AWS 재시도 | 메시지 순서 유지, 같은 요청의 중복 기록 방지 |
| 채팅 종료 | 방 상태와 종료 시각만 갱신하고 메시지 보존 |
| 권한 부족·잘못된 리전·미생성 테이블 | 명확한 서버 오류 처리. 인증 성공으로 처리하거나 조용히 SQLite로 대체하지 않음 |
| 저장소 교체 | 기존 채팅·게임·회원 테스트를 유지하고 DynamoDB 통합 테스트 추가 |

AWS 콘솔 로그인과 AWS Core 연결 등록은 확인했지만 이 설계 단계에서는 AWS 테이블 API 요청·리소스 생성·실제 데이터 읽기·쓰기를 수행하지 않았다. 템플릿의 JSON 구문과 기본 구조는 로컬에서 검증했다. 다음 단계에서 AWS SDK 의존성과 저장 어댑터를 추가하고, SQLite 동기 호출을 비동기 인터페이스로 전환해야 한다. 기존 SQLite 데이터 이전은 별도로 수행하며 이번 설계 작업에서는 파일을 삭제하거나 옮기지 않는다.
