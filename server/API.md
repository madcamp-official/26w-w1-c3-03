# Campfire API

실시간 메시지 본문은 DB에 저장하지 않는다. 방·참여자 식별 정보와 방별 메시지 수는 저장한다. 저장 장애가 발생하면 건수는 실제 전달 수보다 적을 수 있다.

프론트엔드 B·C와 백엔드 A가 공유할 실시간 API 명세이다. 기준 계약은 `CLAUDE.md`와 `client/src/types.ts`이며 기존 이벤트 이름과 데이터 형식을 유지한다.

이 문서의 매칭·메시지·퇴장 기능은 실제 서버에 구현되어 있다. 테스트는 프로젝트 루트에서 `node --test server/test/*.test.mjs`로 실행한다.

## 계정 HTTP API

게시판은 기존 운영 계약인 GET/POST /api/auth/board를 지원하며 SQLite와 DynamoDB 모두 같은 응답을 사용한다. 게시판 익명 쿠키·번호·분류·댓글·페이지 계약은 [게시판 문서](./ops/BOARD-DYNAMODB.md)를 따른다.

POST 요청은 `Content-Type: application/json`을 사용한다. 가입과 로그인에는 `{"username":"cat_12","password":"example-password"}` 형식으로 보낸다. 아이디는 영문, 숫자, 밑줄 4~20자로 대소문자를 구분하지 않는다. 회원가입 비밀번호는 8~20자다. 기존 계정의 로그인을 위해 로그인 시에는 8~128자를 허용한다.

| 요청 | 성공 시 동작 |
|---|---|
| POST /api/auth/signup | 201, 아이디 반환. 가입 후 별도로 로그인한다. |
| POST /api/auth/login | 200, 아이디 반환 및 7일간 유효한 HttpOnly 세션 쿠키 발급 |
| GET /api/auth/me | 200, `{"username":"cat_12","sessionId":"..."}` 또는 비로그인 시 `{"username":null}` |
| POST /api/auth/logout | 200, 세션과 쿠키 삭제 |
| POST /api/auth/album | 로그인 세션과 owner가 일치할 때 도감을 동기화하고 entries를 반환 |

도감은 로그인 전에는 브라우저의 `catline.album.v1`, 로그인 후에는 선택한 DB(SQLite 또는 DynamoDB)에 계정별로 저장한다. 저장소 변경에 따른 HTTP·Socket.IO 요청 형식 변경은 없다.
`action: "load"`는 도감 순서대로 정렬한 guest 배열을 받는다. 각 칸은 null 또는
`{ first, count, unread }`다. 같은 기록의 재전송은 한 번만 합산한다.
중복된 고양이는 최초 만남 중 이른 날짜와 계정의 기존 읽음 상태를 유지한다.
`action: "meet"` 또는 `"read"`는 0부터 시작하는 cat 번호 한 개를 받는다.
새 클라이언트는 만남마다 32자리 소문자 16진수 `requestId`를 생성한다. 서버는 계정과 요청 ID 조합을 7일간 보관하며 이 기간에 같은 요청이 재전송되어도 한 번만 합산한다. 이전 버전의 ID 없는 요청은 요청마다 합산한다.
도감 조회·만남·읽음은 네트워크 오류, 시간 초과, HTTP 408 또는 5xx에서 최대 3회 재시도한다. 401·409는 계정을 재확인하고 이전 계정의 변경을 다른 계정으로 보내지 않는다.
브라우저 오류 중 도감 오류에는 작업(load, meet, read), HTTP 상태(응답 없음은 0), 사유(network, timeout, http, response), 재시도 횟수(0~3)를 추가한다. 계정과 요청 ID는 오류에 포함하지 않는다.

로그아웃하면 브라우저의 도감과 화면 상태를 초기화하며 계정 기록은 보존한다.

같은 경로의 `action: "achievements"`는 `owner`와 `progress`를 받는다.
`progress`는 브라우저가 만든 32자리 소문자 16진수 `source`와 누적 횟수
`clicks`, `wins`, `spins`로 구성된다. 서버는 같은 출처에서 받은 각 항목의 최댓값을
저장하고 계정 전체의 합계를 반환한다. 대화 횟수는 도감의 만남 횟수를 합산한다.
업적은 본인 확인용이며 게임 승수를 포함해 클라이언트가 보고한 값이다.

오류는 `{"error":"안내 문구"}` 형식이다. 입력 오류는 400, 인증 실패는 401, 아이디 중복은 409, 요청 제한은 429다.

`npm start`와 `npm run dev`는 기본적으로 같은 SQLite 파일(`server/data/campfire.sqlite`)에 계정과 세션을 저장한다. 서버를 재시작해도 계정과 만료 전 세션이 유지된다. 개발용 DB를 분리하려면 `DB_PATH` 환경 변수로 다른 파일을 지정한다. 모의 서버는 채팅 기록을 저장하지 않는다.

운영 환경에서는 HTTPS를 사용하고 TLS 종료 프록시에서 `X-Forwarded-Proto`를 설정한다. 로그인·가입·관리자 비밀번호 변경은 IP당 1분에 최대 30회, 서버 전체에서 동시 4건까지 처리한다. 신뢰하는 프록시(기본 127.0.0.1, ::1, 환경 변수 TRUSTED_PROXY_IPS에 쉼표로 구분한 IP를 지정하면 대체, 빈 값으로 비활성화)는 X-Forwarded-For 맨 오른쪽에 실제 접속 주소를 추가하거나 덮어써야 한다. 그 외 연결과 헤더 누락 시 직접 연결 IP를 사용한다.

`GET /healthz`는 계정 테이블 조회가 가능하면 200, 불가능하면 503을 반환한다. 공개 응답에는 ok만 포함한다.

## 관리자 페이지

첫 화면은 모듈 또는 스타일 로드 실패, 앱 시작 오류, 20초 초과 시 온라인 상태에서 한 번만 다시 연다. 재시도 여부는 URL의 `flow_retry=1`로 구분하며 정상 렌더링 후 제거한다. 실행 중인 채팅은 자동 새로고침하지 않는다. 배포 시 새 HTML을 마지막에 교체하고 이전 assets 파일은 교체 후 48시간이 지난 다음 배포에서 정리한다.

`POST /api/client-errors`는 로그인 없이 브라우저가 보고한 오류 유형, 재시도 여부, 번들 버전, 줄과 열을 받는다. 서버에서 수신 시간과 브라우저 종류·주 버전을 추가한다. 오류 본문과 스택은 받지 않는다. JSON 512바이트 이내, 전체 서버 분당 120건으로 제한한다. 최근 5천 건까지 저장하고 서버 시작 및 새 기록 추가 시 7일이 지난 항목을 정리한다. 네트워크 단절 등 전송할 수 없는 오류는 누락될 수 있다.

사용할 계정으로 회원가입 후 서버의 프로젝트 루트에서 `node server/db/admin.mjs grant 아이디`를 실행한다. 실행 중인 서버와 같은 DB_PATH를 사용한다. 계정 소유자를 확인하고 권한을 부여한다. 권한 회수는 `node server/db/admin.mjs revoke 아이디`로 한다. 권한 변경 시 해당 계정의 세션을 모두 삭제하므로 다시 로그인해야 한다.

관리자에게만 `GET /api/auth/me` 응답에 `isAdmin: true`가 추가되고 홈 하단에 관리자 링크가 표시된다. `GET /api/auth/admin`과 `GET /api/auth/admin/stats?page=1&q=cat`은 요청마다 세션과 권한을 확인한다. 비로그인은 401, 일반 회원은 403을 반환한다. 회원 목록은 아이디와 권한만 20명씩 제공한다.

페이지가 보이는 동안 기본 5초마다 갱신한다. 15초, 1분 또는 수동 갱신도 선택할 수 있다. 접속자는 홈을 포함한 채팅 앱의 연결을 브라우저 ID별로 집계한다. 관리자 페이지 자체는 연결을 열지 않는다. 대기자는 대기열 등록 건수, 채팅방은 게임 중인 방을 포함한 현재 방 수다. 모의 서버에서는 가상 상대를 접속자로 세지 않는다.

관리자 세션을 확인한 후 아래 요청을 처리한다. 모든 경로는 `/api/auth/admin`을 기준으로 한다.

| 요청 | 동작 |
|---|---|
| GET /dashboard?view=overview&days=7 | 최근 7·14·30·90·365일 또는 from과 to로 지정한 기간(YYYY-MM-DD, 양 끝 포함 최대 366일)의 한국 시간 기준 일별 통계와 시간대별 매칭은 최대 15초 캐시하며 reportAt은 집계 시각이다. 한국 자정에는 즉시 갱신한다. 게임별 현재 방 수와 실시간 지표는 매번 조회한다. plays는 기간 안에 시작한 미니게임 판 수다. [GAME-PLAYS.md](./GAME-PLAYS.md) 참고 |
| GET /dashboard?view=members | 회원별 가입일, 최근 로그인, 유효 세션 수. q, page, filter(all/admin/member/active), sort(name/recent/joined/sessions) 지원 |
| GET /dashboard?view=profile&user=아이디 | 도감, 업적과 획득 칭호, 종료한 방의 누적 이용량과 대전 전적 |
| GET /dashboard?view=archive&page=1 | 방 ID, 시각, 임시 별명, 메시지 건수 20개씩 조회. room으로 ID 검색 |
| GET /dashboard?view=security&page=1 | 관리자 작업 기록을 50건씩 조회. 다른 사람의 게시글·댓글 삭제 포함 |
| GET /dashboard?view=health | 가동 시간, 메모리, DB 크기, 프록시 적용 여부, 서버·DB 오류 최근 100건. DB 쓰기 실패 시 최대 100건을 메모리에 보관하고 상태 조회 시 저장을 재시도한다. 재시작 시 미저장 내역은 사라진다. |
| GET /dashboard?view=errors | 최근 24시간 유형별 집계 및 최근 7일 중 최신 100건의 브라우저 오류 |
| POST /revoke | username에 해당하는 일반 회원의 모든 세션 종료. 매칭 대기는 바로 취소하고 진행 중인 익명 채팅은 유지한다. 관리자 대상은 거부 |
| POST /password | current 확인 후 본인의 비밀번호를 next(12~128자)로 변경하고 모든 세션 종료 |

회원별 통계는 기능 적용 후 로그인 상태로 입장한 방이 종료될 때 합산한다. 방 ID와 회원 아이디를 연결하는 기록은 남기지 않는다. 게임별 전적은 비회원도 포함하며 기존의 일별 시작 횟수와 집계 범위가 다르다. 분리 테이블에서는 회원별 합계를 account_activity에, 전체 전적은 rooms의 SYSTEM#GAME_TOTALS에 저장한다. 이전 단일 테이블로 복구할 때 이 추가 통계는 이관되지 않는다.

POST는 JSON 본문과 `X-Flow-Admin: 1` 헤더를 요구한다. 권한 부여·회수는 서버 CLI에서만 가능하다. 가입일과 로그인 이력은 스키마 적용 이후부터 기록한다. 기존 회원의 알 수 없는 날짜는 빈 값으로 둔다. 일별 참여자는 그날 시작된 방의 브라우저 ID 해시를 중복 제거한 수다. 채팅 내용, 브라우저 ID, 비밀번호 해시, 세션 토큰은 관리자 응답에 포함하지 않는다. CSV는 회원 정보 없이 일별 집계만 제공한다.

## 채팅방 미니게임

클라이언트는 `game_action`에 `revision`과 `action`을 보낸다. 매칭 직후 버전은 0이며 이후에는 마지막 `game_state`의 버전을 사용한다.

| action | 동작 |
|---|---|
| `submitMenus` | 공동 룰렛에서 서로 다른 메뉴 3개를 `items` 문자열 배열로 확정 |
| `spin` | 양쪽 메뉴가 확정되면 한 사람이 공동 추첨 시작 |
| `invite` | 대기 또는 결과 화면에서 `kind`를 `tic`, `gomoku`, `balance`, `wheel`, `baseball`, `word`, `profile`, `darts`, `yacht` 중 하나로 지정해 초대. 뒤의 다섯 게임은 `matched`의 `games`에 있을 때만 가능. `gomoku`는 한 수의 시간 `turnSeconds`를 5, 10, 15 중 하나로 지정할 수 있다. 없으면 5초, 다른 값이면 초대를 무시하며 다른 게임에서는 쓰지 않는다 |
| `guess` | 숫자야구는 `text`에 1~9 중 서로 다른 숫자 3개, 단어 맞추기는 자모 5개를 문자열로 전달. 상대 맞추기는 내 차례에 지금 항목의 답을 전달 |
| `answers` | 상대 맞추기에서 `answers`에 내 정답 `{ gender, class, mbti, name }`을 전달. 한 판에 한 번만 가능하며 시작에 동의한다는 뜻이다 |
| `throw` | 다트에서 내 차례에 `vx`와 `vy`를 전달. 1초에 던지는 영역 너비의 몇 배를 쓸었는지이며 오른쪽과 위쪽이 양수다 |
| `roll` | 요트 다이스에서 내 차례에 주사위를 굴림. `keep`은 남길 주사위를 참으로 표시한 5칸 배열이며 첫 번째 굴림에서는 무시 |
| `score` | 요트 다이스에서 굴린 뒤 `category`(0~11)에 기록하고 차례를 넘김 |
| `accept` | 초대받은 사람이 수락 |
| `cancel` | 보낸 사람은 취소, 받은 사람은 거절 |
| `move` | `at`에 왼쪽 위부터 행 우선으로 센 0 기반 위치 전달 |
| `resign` | 진행 중 기권. 텔레파시 게임은 승패 없이 종료 |
| `pick` | 텔레파시 게임에서 `at`에 0 또는 1 전달. 한 문제에 한 번만 고를 수 있다 |

서버는 텔레파시 선택과 준비, 공동 룰렛의 첫 제출, 숫자야구와 단어 맞추기의 오답, 상대 맞추기의 첫 정답 입력을 제외한 상태 전환마다 버전을 1 올리고 두 참가자에게 각자의 `game_state`를 보낸다. `phase`는 `idle`, `invite`, `play`, `over` 순으로 진행한다. `mine`, `turn`, `board`, `winner`에서 1은 X 또는 흑돌, 2는 O 또는 백돌이다. 0은 빈칸 또는 무승부다. `last`는 마지막 위치, `line`은 승리한 위치 목록이다. 오래된 버전, 차례 위반, 중복 착수는 무시한다. 게임은 채팅방과 함께 만료되며 별도로 저장하지 않는다.

숫자야구의 `kind`는 `baseball`이다. 두 사람이 같은 정답을 동시에 추측하고, 서버가 먼저 처리한 정답이 이긴다. `guesses`는 내 기록이고 각 항목은 `text`와 `marks`([스트라이크, 볼])다. 진행 중에는 상대의 기록 대신 횟수인 `partnerCount`만 보내며, `over`에서 `answer`와 `partnerGuesses`를 공개한다. `match`는 수락했을 때의 버전으로 한 판 동안 바뀌지 않는다. 형식이 잘못됐거나 같은 사람이 0.7초 안에 다시 보낸 추측은 무시한다. 초대 수락 후 3초간 추측을 받지 않고 그 뒤에 제한 시간 3분을 시작한다. 추측해도 다시 시작하지 않는다. 처음의 `turnRemainingMs`에는 준비 시간 3초도 포함된다. 시간이 지나면 `reason: timeout`과 `winner: 0`을 보낸다.

단어 맞추기의 `kind`는 `word`이고 상태의 형식, 승패, 추측 간격, 제한 시간은 숫자야구와 같다. `text`는 자음 14개와 모음 10개만 쓴 5칸이며 쌍자음, 겹모음, 겹받침은 나눠 보낸다(예: 까치 → `ㄱㄱㅏㅊㅣ`). 글자로 조합되지 않는 입력은 무시하고, 사전에 있는 단어인지는 확인하지 않는다. `marks`는 칸마다 2(자리까지 맞음), 1(자리가 다름), 0(없음)이다. `answer`는 "수박"처럼 글자로 보낸다. 단어 목록은 `server/games/words.mjs`에만 두고 화면 코드에 넣지 않는다.

상대 맞추기의 `kind`는 `profile`이다. `stage`가 `setup`이면 두 사람이 `answers`로 자기 정답을 입력한다. `gender`는 남 또는 여, `class`는 1~99의 숫자 문자열(예: `"3"`), `mbti`는 대문자 네 글자, `name`은 한글 2~10자다. 이 단계에서는 `ready`와 `partnerReady`만 알린다. 둘 다 입력하면 `quiz`로 바뀌고 `item`(지금 항목)과 `turn`(답할 사람)이 온다. 항목은 성별, 분반, MBTI, 이름 순서이고 초대한 사람부터 한 번씩 답한다. `results`의 각 항목은 `player`(답한 사람), `item`, `text`, `correct`이며, 시간 안에 답하지 못하면 `text`가 `null`이다. 8번 답하면 맞힌 수로 `winner`를 정한다. 제한 시간은 입력 2분, 답하기 차례마다 1분이다. 입력 단계에서 `resign`하거나 시간이 지나면 승패 없이 `phase: idle`, `reason: decline`이 된다. 입력한 정답은 서버 메모리에만 두었다가 게임이 끝나면 지우고, 틀렸거나 게임이 끝난 뒤에도 보내지 않는다.

다트의 `kind`는 `darts`다. 초대한 사람부터 번갈아 세 발씩 던진다. 화면은 손놀림만 보내고 착지점과 점수는 서버가 계산하므로 두 사람이 같은 결과를 본다. `throws`의 각 항목은 `player`, `x`, `y`, `score`이고, 판의 가운데가 (0, 0), 반지름이 1이며 오른쪽과 위쪽이 양수다. 빗나간 다트는 점수가 0이고 판 바로 바깥 위치를 보낸다. `turn`은 `play`에만 있다. 숫자가 아니거나, 위로 던지지 않았거나, 너무 느린 값은 무시한다. 한 발에 15초이고 시간이 지나면 차례인 사람이 `reason: timeout`으로 진다. 여섯 발을 던지면 합계로 `winner`를 정한다. 조작감을 정하는 값은 `server/games/rules.json`의 `darts`에 있다. `aim`이 크면 좌우로 더 많이 벗어나고, `centerSpeed`는 가운데에 꽂히는 빠르기, `speedRange`는 판 가장자리까지의 빠르기 차이다.

요트 다이스의 `kind`는 `yacht`다. 초대한 사람부터 번갈아 한 차례에 최대 세 번 굴리고 빈 족보 하나에 기록한다. 주사위는 서버가 굴린다. `dice`는 지금 눈(굴리기 전에는 빈 배열), `kept`는 마지막 굴림에서 남긴 주사위, `rolls`는 굴린 횟수다. `scores`는 [초대한 사람, 초대받은 사람]의 족보별 점수이며 비어 있으면 `null`이다. `last`는 방금 기록한 `player`, `category`, `points`, `dice`다. 족보 번호는 0~5가 에이스~식스, 6 초이스, 7 포 다이스, 8 풀하우스, 9 스몰 스트레이트, 10 라지 스트레이트, 11 요트다. 점수 규칙은 `server/games/yachtRules.mjs`에 있고 화면도 같은 파일을 쓴다. 굴리거나 기록할 때마다 30초를 새로 주며 시간이 지나면 차례인 사람이 `reason: timeout`으로 진다. 둘 다 12칸을 채우면 합계로 `winner`를 정한다.

배포 전에 열어 둔 화면은 새 게임을 모르므로, 화면은 `join_queue`의 `games`에 지원하는 새 게임 목록을 보낸다. 서버는 두 사람이 모두 지원하는 게임만 `matched`의 `games`에 담고 그 밖의 새 게임 초대는 무시한다. 함께 할 새 게임이 없으면 `games`를 보내지 않는다.

공동 룰렛의 `kind`는 `wheel`이다. 각자 12자 이내의 메뉴 3개를 확정한다. 둘 다 제출할 때까지 `mineReady`와 `partnerReady`만 표시하고 `items`는 비워 둔다. 두 번째 제출 후 양쪽에 같은 순서로 여섯 칸을 공개하며 겹치는 메뉴도 각각 한 칸씩 유지한다. `spin`을 받으면 서버에서 동일 확률로 정한 `index`(0~5)를 양쪽에 전송하고 3.4초 후 `over`로 전환한다. 회전 전 `resign`은 결과 없이 대기 상태로 돌아간다.

텔레파시 게임의 `kind`는 `balance`다. `play`와 `over`에는 `board` 대신 `options`, `round`, `rounds`, `answered`, `matches`, `myPick`, `partnerPicked`, `partnerPick`이 온다. 둘 다 고르기 전에는 `partnerPicked`만 알리고 `partnerPick`은 `null`이다. 둘이 동시에 골라도 모두 반영되도록 `pick`은 버전을 올리지 않는다. 문제 목록은 `server/balance.mjs`에 있다.

문제마다 두 참가자는 10초 동안 선택한다. `turnRemainingMs`는 남은 선택 시간이며 먼저 답해도 연장되지 않는다. 시간이 지나면 `timedOut`이 참이 되고 3초 뒤 자동으로 진행한다. 종료 시 `review`에 시간 초과 문제도 순서대로 담는다. `myPick`은 선택한 인덱스 또는 미선택 시 null이며 시간 초과 시 `partnerPick`은 null이다. `answered`와 일치율에는 둘 다 응답한 문제만 포함한다.

틱택토는 한 수에 5초, 오목은 초대한 사람이 고른 `turnSeconds`초다. 오목의 `turnSeconds`는 `invite`, `play`, `over` 상태에 들어 있다. 두 게임 모두 초대 수락 후 3초간 착수를 막고 첫 수의 시간을 시작한다. 첫 수의 `turnRemainingMs`에는 준비 시간도 포함된다. 유효한 착수 후에는 준비 없이 다음 차례가 시작된다. 진행 중인 보드 게임의 `turnRemainingMs`는 서버가 상태를 보낼 때 남은 착수 시간(ms)이다. 채팅방으로 돌아가도 계속 흐른다. 제한 시간 내에 두지 못하면 서버가 `phase: over`, `reason: timeout`과 상대방의 `winner` 번호를 보낸다.

`game_state`의 두 번째 인자는 두 참가자에게 공통으로 전달하는 남은 채팅 시간(ms)이다. 초대 중 `invitePaused`가 참이면 최대 10초 동안 시계를 멈춘다. `pauseLeftMs`는 남은 초대 일시정지 시간(ms)이다. 그 뒤 초대는 유지하고 시계만 재개한다. 거절·취소 시 즉시 재개한다. 서버는 `play` 진입 시 방 만료 예약을 해제하고, `over` 진입 시 남아 있던 시간만큼 다시 예약한다. 게임판을 접거나 메시지를 보내도 타이머 상태는 변하지 않는다.

텔레파시에서 둘 다 답하면 서버가 남은 시간인 `advanceInMs`를 전달하고, 공개 3초 후 다음 문제나 최종 결과로 자동 전환한다.

### 빠른 반응

클라이언트는 `reaction`에 `server/catalog.json`의 `reactions` 배열 번호(0부터 시작하는 정수)를 보낸다. 게임이 `play` 또는 `over`일 때만 받으며, 서버는 두 참가자에게 `reaction`으로 `{ sender: "me" 또는 "partner", index }`를 한 번씩 보낸다. 잘못된 번호와 0.7초 안에 다시 보낸 반응은 무시한다. 게임 버전과 채팅 시간에는 영향을 주지 않고, 메시지로 취급하지 않으므로 DB에 저장하지 않는다.

## 연결 정보

| 항목 | 값 |
|---|---|
| 개발 서버 | `http://localhost:3000` |
| 프로토콜 | Socket.IO 4.x |
| namespace | `/` (기본값) |
| path | `/socket.io` (기본값) |
| 클라이언트 | `socket.io-client` |
| 연결 시작 | 사용자가 대화 시작을 눌렀을 때 `socket.connect()` |
| 클라이언트 설정 | `autoConnect: false`, `reconnection: false` |
| 인증 | 로그인 선택 사항. 채팅은 현재 소켓 연결을 사용자로 구분 |

프론트는 기존 Vite 프록시를 통해 `io({ autoConnect: false, reconnection: false })`로 연결한다. 아래 이벤트는 HTTP URL이 아니라 Socket.IO 이벤트이다. 채팅용 REST 엔드포인트는 제공하지 않는다. `GET /`는 실행 확인용 텍스트 `Campfire server`만 반환한다.

방 ID, 사용자 ID, 상대 ID는 요청에 넣지 않는다. 서버가 현재 연결을 기준으로 방과 상대를 찾는다. `socket.id`는 현재 연결의 식별자이며 재접속하면 새 연결로 취급한다.

### 브라우저 ID 전달

브라우저는 `crypto.randomUUID()`로 UUID v4를 한 번 생성해 localStorage에 보관하고, 연결할 때 `auth: { clientId }`로 전달한다. 이 값은 개별 업무 이벤트에 넣지 않는다. 서버는 UUID를 소문자로 정규화한 SHA-256 해시만 DB에 저장한다.

현재 `client/src/socket.ts`에는 auth 전달이 아직 없다. 아래는 C 담당자에게 전달할 연동 예시이며 해당 파일을 수정하지는 않았다.

```js
const key = "campfire.clientId";
let clientId = localStorage.getItem(key);
if (!clientId) {
  clientId = crypto.randomUUID();
  localStorage.setItem(key, clientId);
}
const socket = io({
  autoConnect: false,
  reconnection: false,
  auth: { clientId },
});
```

명시한 clientId가 UUID v4 형식이 아니면 `connect_error`의 message가 `INVALID_CLIENT_ID`가 된다. 기존 프론트와의 호환을 위해 clientId 생략 시 연결마다 임시 ID를 생성해 해시로 저장한다. 이 임시 ID는 브라우저에 전달·보관되지 않으므로 다음 연결의 기록과 연관 지을 수 없다. 브라우저 데이터가 삭제되면 기존 기록의 식별 정보도 잃는다.

## 이벤트 요약

| 방향 | 이벤트 | 데이터 | 목적 |
|---|---|---|---|
| 클라이언트 → 서버 | `join_queue` | 없음 | 매칭 대기 등록 |
| 클라이언트 → 서버 | `leave_queue` | 없음 | 대기 취소 |
| 클라이언트 → 서버 | `send_message` | `{ text: string }` | 현재 방에 메시지 전송 |
| 클라이언트 → 서버 | `leave_room` | 없음 | 현재 방 종료 |
| 서버 → 클라이언트 | `waiting` | 없음 | 대기 등록 완료 |
| 서버 → 클라이언트 | `matched` | `{ myNickname: string, partnerNickname: string, startedAt: number, topicOffset: number }` | 매칭 완료 |
| 서버 → 클라이언트 | `new_message` | `{ sender: "me" 또는 "partner", text: string, sentAt: number }` | 메시지 수신 |
| 서버 → 클라이언트 | `room_expired` | 종료 시각(ms) | 대국 시간을 제외한 120초가 지나면 양쪽 대화를 종료하고 재매칭을 허용한다. |
| 서버 → 클라이언트 | `partner_left` | 없음 | 상대 퇴장 또는 연결 해제 |

업무 요청에는 acknowledgement 콜백이나 HTTP 상태 코드가 없다. 잘못된 상태·입력의 요청은 무시하고 별도 업무 오류 이벤트는 보내지 않는다. `connect`, `connect_error`, `disconnect`는 Socket.IO가 제공하는 연결 이벤트이다.

## 서버 상태와 프론트 상태

| 시점 | 서버 상태 | 프론트 상태 |
|---|---|---|
| 연결 직후 | `idle` | `home` 또는 연결 진행 중 |
| 대기 등록 완료 | `waiting` | `waiting` |
| 매칭 완료 | `chatting` | `chatting` |
| 본인이 나감 | `idle` | `home` |
| 상대가 나감 | `idle` | `ended` |
| 연결 끊김 | 사용자 제거 | `home`과 안내 문구 |

서버에서 `idle`인 연결은 다시 매칭을 요청할 수 있다. 방이 끝나도 자동으로 대기열에 등록하지 않는다.

## 1. join_queue

```js
socket.emit("join_queue");
```

연결된 사용자가 `idle`이면 대기열에 한 번 등록하고 본인에게 `waiting`을 보낸다. 유효한 대기자가 두 명이면 등록 순서대로 선택하여 방을 만들고 두 사용자에게 `matched`를 보낸다.

각 사용자는 자신의 `waiting`을 `matched`보다 먼저 받는다. 대기 시간이 거의 없는 즉시 매칭에서도 순서는 같다. 한 방의 두 별명은 서로 다르며 직전 상대와 다시 매칭될 수도 있다. 대기 시간제한은 없다.

로그인한 화면은 `/api/auth/me`의 `sessionId`를 `join_queue`에 함께 보낸다. 서버는 대기 중인 연결의 계정을 메모리에만 기억하고, 관리자가 세션을 종료하거나 비밀번호를 바꾸면 해당 계정의 대기 연결을 끊는다. 이미 끝난 `sessionId`로 등록해도 연결을 끊는다. 클라이언트는 대기 중 해제 사유가 `io server disconnect`면 재시도하지 않고 홈에서 세션 종료를 안내한다.

이미 `waiting` 또는 `chatting`인 사용자의 요청은 무시한다. `waiting` 확인도 반복해서 보내지 않는다. 한 연결이 자기 자신과 매칭되지 않는다.

## 2. leave_queue

```js
socket.emit("leave_queue");
```

`waiting`인 사용자를 대기열에서 제거하고 `idle`로 바꾼다. 취소 확인 이벤트는 없으므로 프론트는 기존 동작처럼 취소 즉시 홈으로 이동한다. `idle`이나 `chatting`에서 호출하면 무시한다.

**취소와 매칭이 겹친 경우:** 서버가 먼저 매칭을 완료했다면 `leave_queue`는 방을 닫지 않는다. 프론트는 현재 화면이 `waiting`이 아닐 때 도착한 `matched`를 무시하고 `leave_room`을 보내야 한다. 현재 `useChat.ts`에 이 처리가 있다. 그 사이 새 대기를 요청했다면 방에서 나간 뒤 `join_queue`를 다시 보낸다.

## 3. matched

```js
socket.on("matched", ({ myNickname, partnerNickname }) => {
  // 두 별명을 표시하고 이전 방의 화면 메시지 목록을 비운다.
});
```

예를 들어 A와 B가 매칭되면 다음과 같이 각자 관점으로 받는다.

```js
// A가 수신
{ myNickname: "졸린 수달", partnerNickname: "느긋한 고래" }

// B가 수신
{ myNickname: "느긋한 고래", partnerNickname: "졸린 수달" }
```

위 예시에서는 별명만 표시했다. 서버는 방마다 첫 추천 주제의 인덱스(`topicOffset`)를 무작위로 뽑아 두 사람에게 같은 값으로 보낸다. 서버는 `change_topic` 요청의 `revision`이 현재 버전과 같으면 남은 주제 중 하나를 무작위로 뽑아 두 사람에게 `topic_changed`로 `{ revision, topicIndex }`를 보낸다. 목록을 모두 소진하면 다시 추첨하며 직전 주제가 연속으로 나오지 않는다.

별명 값은 예시이며 서버에서 매번 선택한다. 응답에는 방 ID나 연결 ID를 포함하지 않는다.

## 4. send_message

```js
socket.emit("send_message", { text: "안녕하세요" });
```

| 필드 | 타입 | 조건 |
|---|---|---|
| `text` | string | `trim()` 후 길이 1~500 |

길이는 기존 프론트와 같은 JavaScript `string.length` 기준이다. 한글 `가`는 1, 이모지 `😀`는 2로 계산된다. 길이는 공백 제거 후 검사하며 500을 초과하면 자르지 않고 거절한다. 현재 프론트는 보내기 전에 500으로 잘라서 전달한다.

서버는 다음 요청을 무시한다.

- 본문 없음, `null`, `text` 누락 또는 문자열이 아닌 `text`
- 공백만 있는 문자열 또는 제한 초과 문자열
- `idle` 또는 `waiting` 사용자의 전송
- 실제 활성 방에 속하지 않은 사용자의 전송

추가로 전달한 `roomId`, `sender`, `senderId`, `sentAt` 등은 사용하지 않는다. 메시지는 현재 소켓이 속한 방의 상대에게만 전달한다. 서버가 발신자와 전송 시각을 결정한다. 유효한 메시지는 DB에 저장하며 본문을 서버 로그에 남기지 않는다. 저장에 실패해도 README 정책에 따라 메시지는 전달한다.

## 5. new_message

```js
socket.on("new_message", ({ sender, text, sentAt }) => {
  // 이 이벤트를 받았을 때만 화면 목록에 추가한다.
});
```

| 필드 | 타입 | 의미 |
|---|---|---|
| `sender` | `"me"` 또는 `"partner"` | 수신자 기준 발신자 |
| `text` | string | 서버에서 앞뒤 공백을 제거한 내용 |
| `sentAt` | number | 서버가 생성한 Unix epoch 밀리초 (`Date.now()`) |

유효한 전송 요청 하나에 대해 발신자와 상대에게 각각 한 번 보낸다. 두 사람이 받는 `text`와 `sentAt`은 같고 `sender`만 다르다.

```js
// 발신자 수신
{ sender: "me", text: "안녕하세요", sentAt: 1798700400000 }

// 상대 수신
{ sender: "partner", text: "안녕하세요", sentAt: 1798700400000 }
```

다른 방의 사용자나 대기자에게는 전달하지 않는다. 화면은 전송 버튼을 누를 때 미리 추가하지 않고 `new_message` 수신 시 추가해야 중복 표시되지 않는다.

서버가 처리한 순서대로 양쪽에 이벤트를 보낸다. Socket.IO는 연결이 끊기는 순간의 수신 완료를 보장하지 않는다. 메시지 본문은 DB에 저장하지 않는다.

## 6. leave_room

```js
socket.emit("leave_room");
```

현재 채팅방을 닫고 두 사용자를 서버의 `idle` 상태로 바꾼다. 종료한 방과 Socket.IO 방 가입 정보를 정리한다. 상대에게만 `partner_left`를 보내고 본인에게는 별도 완료 이벤트를 보내지 않는다.

프론트는 직접 나가도 결과 화면으로 이동한다. 이미 방이 없는 경우와 중복 퇴장 요청은 무시한다. 대기 중에는 방이 없으므로 대기를 취소하려면 `leave_queue`를 사용해야 한다.

## 7. partner_left

```js
socket.on("partner_left", () => {
  // 입력을 막고 ended 화면으로 전환한다.
});
```

상대가 `leave_room`을 보내거나 연결이 끊겼을 때 수신한다. 데이터와 종료 사유 필드는 없다. 이미 서버에서 방이 정리된 상태이므로 추가 퇴장 요청 없이 `join_queue`로 새 상대를 찾을 수 있다.

현재 프론트는 기존 메시지를 화면에 남기고 입력만 막는다. 새로운 `matched`를 받으면 이전 목록을 비운다. 종료한 방·참여자·메시지는 DB에 보존한다. MVP에서는 기록 조회 API와 화면을 제공하지 않으며 새 방으로 이전 기록을 재전송하지 않는다.

## 8. 연결 해제

새로고침, 창 닫기, 명시적 `socket.disconnect()`, 네트워크 단절을 서버가 감지하면 공통 방 종료 처리를 수행한다. 대기열과 사용자 목록에서도 해당 연결을 제거한다. 네트워크 단절 감지에는 Socket.IO의 연결 확인 시간이 걸릴 수 있다.

Socket.IO 자체도 연결 해제 시 해당 소켓의 방 가입을 해제한다. 서버는 여기에 더해 서비스의 방·사용자 상태를 정리하고 상대에게 알린다. [Socket.IO 방 문서](https://socket.io/docs/v4/rooms/)

클라이언트는 홈에서 소켓을 연결한다. 매칭 요청 중이거나 대기 중이면 약 30초간 재연결을 시도하고 기존 고양이 선택으로 `join_queue`를 보낸다. 대기 취소 시 매칭 재시도도 중단한다. 홈과 결과 화면에서는 15초 간격으로 연결만 복구한다. 대화 중 연결이 끊기면 종료 화면을 표시하며 기존 방을 복구하지 않는다.

자동 배포는 직전 성공 커밋과 비교해 서버와 패키지 파일에 변경이 없고 서버가 응답하면 재시작을 생략한다. 서버 재시작이 필요하면 프로젝트 루트의 `.campfire-drain` 파일을 통해 새 매칭을 보류하고 기존 방 종료를 최대 150초 기다린다. 배포 신호가 사라지거나 20초 이상 갱신되지 않으면 매칭을 재개한다.

## 최소 사용 예시

실제 서버를 실행한 뒤 프로젝트 안에서 아래 코드를 `.mjs` 파일로 저장하고 두 터미널에서 실행하면 매칭과 인사 메시지 교환을 확인할 수 있다. 브라우저에서는 기존 `client/src/socket.ts`와 `useChat.ts`를 사용한다.

```js
import { io } from "socket.io-client";

const socket = io("http://localhost:3000", {
  autoConnect: false,
  reconnection: false,
});

socket.on("connect", () => socket.emit("join_queue"));
socket.on("waiting", () => console.log("대기 등록 완료"));
socket.on("matched", (info) => {
  console.log("매칭 완료", info);
  socket.emit("send_message", { text: "안녕하세요" });
});
socket.on("new_message", (message) => console.log(message));
socket.on("partner_left", () => console.log("상대가 나갔습니다"));
socket.on("connect_error", (error) => console.error(error.message));
socket.on("disconnect", (reason) => console.log("연결 해제", reason));
socket.connect();

// 대기 취소: socket.emit("leave_queue");
// 방 퇴장: socket.emit("leave_room");
// 새 상대 찾기: socket.emit("join_queue");
```

## 개발 중 실행

프로젝트 루트의 WSL Bash에서:

```bash
source ~/.nvm/nvm.sh
node server/index.mjs
```

프론트는 별도 터미널에서 `npm run dev:client`로 실행한다. 루트의 `npm run dev`는 mock 서버도 실행하므로 실제 서버와 함께 실행하지 않는다. 포트를 바꿀 경우 C와 프록시 대상을 맞춘다.

방·참여자 기록과 종료 시각은 저장한다. 새 메시지 본문은 저장하지 않는다. 자세한 내용은 [DB.md](./DB.md)를 참고한다.

지난 대화 조회 API·화면, 채팅 만료 타이머, 빌드된 프론트 제공과 배포는 구현 범위에 포함하지 않았다. 실시간 상태는 단일 프로세스 메모리에 있으며 재시작 시 초기화되지만 DB 파일의 기록은 남는다.

### 같은 상대와 한 번 더

두 클라이언트가 join_queue에 canRepeat: true를 보내고 종료 시 연결되어 있으면 서버가 chat_again으로 30초 동안 유효한 제안 { id, state: "available", remainingMs }를 보낸다. 양쪽은 { id, accept: boolean }으로 같은 이벤트에 응답한다. 첫 동의에 sent / received를 보내고 두 번째 참가자까지 동의하면 기존 별명으로 새 방을 만들어 matched에 againId를 포함한다. 메시지와 게임은 초기화한다. 취소, 거절, 새 매칭, 연결 종료는 closed, 시간 초과는 expired로 끝낸다.

## 몰캠 게시판

글 등록·수정 시 선택 필드 `photo`에는 JPEG 데이터 URL 한 장(최대 380,000자, 긴 변 1,600px)을 넣는다. 수정 시 생략하면 기존 사진을 유지하며 null이면 제거한다. 사진은 글 상세 응답에만 포함하고 댓글에는 첨부할 수 없다.

로그인 없이 읽고 쓸 수 있다. 로그인 후 작성한 글과 댓글은 서버가 확인한 계정으로 소유권을 구분한다. 같은 계정은 다른 브라우저에서도 관리할 수 있다. 비회원 글과 계정 연동 도입 전의 글은 로그아웃 상태에서 기존 `flow_board` 쿠키로 관리한다. 쿠키가 사라지면 해당 글과 댓글의 관리 권한을 복구할 수 없다. 이모지 반응과 고양이 그림은 브라우저별로 유지한다. 게시글과 댓글의 공개 별명은 모두 ‘몰입냥이’로 표시한다.

새 글 저장이 끝나면 서버는 연결된 클라이언트에 `board_post` 이벤트로 `{ id, category }`를 전송한다. 수정·삭제 이벤트는 여기에 `action`, `commentId`(글은 null), `previous`(기존 분류)를 포함한다. 목록은 각 브라우저의 쿠키로 다시 조회한다. 댓글 등록이나 실패에는 이벤트를 보내지 않는다.

| 요청 | 입력 | 응답 |
| --- | --- | --- |
| GET /api/auth/board | 선택 쿼리 `category`, `before` (마지막 글 ID) | `cat`, 최신순 `posts` 최대 20개, `more` |
| POST /api/auth/board | JSON `category` (같이해요, 질문, 잡담, 홍보), `title` 1~60자, `body` 1~1000자 | 201 및 글 `id` |
| GET /api/auth/board?id=글ID | 양의 정수 | 게시글과 등록순 `comments`. 답글은 `replyTo` 포함. 원댓글 삭제 시에도 답글 유지 |
| POST /api/auth/board?id=글ID | JSON `body` 1~200자, 답글은 같은 글의 원댓글 ID인 `replyTo` 추가 | 201 및 부모 글 `id`, 답글은 `replyId` 포함 |
| POST /api/auth/board?id=글ID | JSON `reaction` (heart, laugh, sad, ok, no, zzz), `on` (true면 달기, false면 취소), 선택 `entry` (댓글 ID, 없으면 글) | 200 및 해당 글·댓글의 `reactions` |
| POST /api/auth/board?id=글ID | `action: "edit"` 및 글 등록과 같은 세 필드. 댓글은 `commentId`와 `body`만 추가 | 200 및 글 `id` |
| POST /api/auth/board?id=글ID | `action: "delete"`와 선택 항목 `commentId` | 200 및 글 `id` |

수정은 작성자만, 삭제는 작성자와 관리자만 가능하다. 관리자는 로그인 세션으로 확인하며 회원과 비회원의 글과 댓글을 모두 삭제할 수 있다. 요청 형식은 작성자와 같다. 관리자가 다른 사람의 글이나 댓글을 삭제하면 관리자 작업 기록에 `delete_post` 또는 `delete_comment`와 글·댓글 번호를 남긴다. 글 내용과 작성자는 남기지 않으며 삭제한 글은 복구할 수 없다. 권한이 없으면 403, 대상이 없거나 댓글이 해당 글에 속하지 않으면 404를 반환한다. 글을 삭제하면 소속 댓글도 삭제하고, 글이나 댓글에 달린 이모지도 함께 삭제한다.

`cat`은 고양이 번호, `created`는 밀리초 단위 시각이다. `mine`은 내가 작성했으면 1, 아니면 0이다. 게시글 목록과 본문에서 `writer`는 `mine`과 같다. 댓글과 답글에서 `writer`는 원글 작성자가 썼으면 1, 아니면 0이다. 목록의 `replies`는 댓글 수다.

`reactions`는 `{ emoji, count, mine }` 배열이며 1개 이상인 이모지만 담는다. 목록에는 `mine`이 없다. 한 사람이 글이나 댓글 하나에 서로 다른 이모지를 5개까지 달 수 있고, 넘으면 409를 반환한다. 이모지 종류와 제한은 `server/catalog.json`에 있다.

잘못된 입력은 400, 없는 글은 404, 지원하지 않는 메서드는 405, JSON 이외의 등록 요청은 415, 같은 작성자의 분당 20회 초과 등록은 429, 저장소 오류는 503과 함께 `error`를 반환한다.

### 프론트에서 관리자 삭제 버튼 만들기

서버 기능은 준비돼 있고 화면은 아직 없다. 지금 화면은 `mine`이 1인 글과 댓글에만 수정·삭제 버튼을 보여준다.

**버튼을 보여줄 조건**

| 버튼 | 조건 |
|---|---|
| 수정 | `mine`이 1일 때만. 관리자도 다른 사람의 글은 고칠 수 없다 (403) |
| 삭제 | `mine`이 1이거나, `GET /api/auth/me` 응답의 `isAdmin`이 true일 때 |

`isAdmin`은 `client/src/useAlbum.ts`가 이미 읽어 둔다. 게시판 화면에 넘겨주면 된다. 이 값은 버튼 표시에만 쓰며, 실제 권한은 서버가 요청마다 로그인 세션으로 확인한다.

**요청**은 작성자가 삭제할 때와 같다. 관리자 여부를 따로 보내지 않고, `X-Flow-Admin` 헤더도 필요 없다.

```js
// 글 삭제
fetch("/api/auth/board?id=" + postId, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ action: "delete" }),
});
// 댓글이나 답글 삭제: body를 { action: "delete", commentId }로 보낸다.
```

| 응답 | 화면에서 할 일 |
|---|---|
| 200 | 목록이나 댓글에서 제거 |
| 403 | 로그인이 끝났거나 관리자 권한이 없음. 로그인 상태를 다시 확인 |
| 404 | 이미 삭제됨. 목록을 다시 조회 |
| 503 | 삭제를 마치지 못했을 수 있음. 다시 시도하도록 안내 |

**삭제 확인창을 꼭 거치기를 권한다.** 글을 삭제하면 댓글, 답글, 사진, 이모지까지 함께 사라지고 복구할 수 없다. `BoardScreen.tsx`에 있는 작성자용 삭제 확인창을 그대로 쓸 수 있다. 관리자가 다른 사람의 글을 지울 때는 본인 글로 착각하지 않도록 "다른 사용자가 쓴 글이에요" 같은 문구를 더하는 것이 좋다.

관리자가 다른 사람의 글이나 댓글을 삭제하면 관리자 페이지의 작업 기록에 자동으로 남는다. 화면에서 따로 보낼 것은 없다.

## 1인용 단어와 오늘의 단어

| 요청 | 입력 | 응답 |
| --- | --- | --- |
| GET /api/auth/word | 없음 | 혼자 하는 단어 맞추기의 `word` 하나. 판정은 화면이 하며 오늘의 단어와 관계없다 |
| GET /api/auth/daily | 없음 | 아래의 상태 |
| POST /api/auth/daily | `{ "action": "start" }` | 오늘의 도전을 시작한 상태. 이미 시작했으면 그대로 둔다 |
| POST /api/auth/daily | `{ "action": "guess", "day": "2027-01-10", "text": "ㅅㅜㅂㅏㄱ" }` | 추측을 반영한 상태. 이미 맞혔거나 이미 낸 답이면 바꾸지 않는다 |
| POST /api/auth/daily | `{ "action": "register", "day": "2027-01-10", "name": "졸린 수달" }` | 손님이 맞힌 기록을 이 이름으로 랭킹에 올린 상태. 이미 이름이 있으면 바꾸지 않는다 |

상태는 `{ day, username, admin, total, average, ranking, play }`다. `day`는 한국 시간의 날짜, `admin`은 관리자로 로그인했는지, `total`은 맞힌 사람 수, `average`는 이름을 등록하지 않은 손님까지 포함해 맞힌 사람들의 평균 `{ tries, elapsed }`(도전 횟수, 걸린 시간 ms. 반올림하지 않음)이며 맞힌 사람이 없으면 `null`이다. 관리자의 기록은 `total`, `average`, `ranking`에 넣지 않는다. `ranking`에는 아이디가 있거나 이름을 등록한 기록만 넣으므로 `total`보다 적을 수 있다. 먼저 맞힌 순서로 100명까지이며 항목은 `rank`, `name`, `member`(아이디로 올렸는지), `solvedAt`(맞힌 시각, ms), `elapsed`(걸린 시간, ms), `tries`이고 내 기록에만 `mine: true`가 있다. `play`는 시작 전에는 `null`, 진행 중에는 `{ guesses: [{ text, marks }] }`다. 맞힌 뒤에는 `answer`와 내 랭킹 항목인 `result`를 더한다. 관리자와 이름을 등록하지 않은 손님의 `result`는 `rank`가 `null`이고, 이름을 등록할 수 있는 손님에게는 `unnamed: true`가 있다. 맞히기 전에는 정답을 보내지 않는다.

GET은 참여자를 구분하는 HttpOnly 쿠키 `flow_daily`를 발급하고, DB에는 그 해시만 저장한다. 채팅의 브라우저 ID와는 관계없는 값이다. 로그인했으면 계정의 기록을 먼저 찾고, 없으면 이 브라우저의 기록을 쓴다. 손님으로 시작했어도 맞히기 전에 로그인하면 아이디로 기록한다. 손님으로 맞힌 뒤 로그인하면 다음 요청(GET 포함) 때 기록에 아이디를 붙인다. 이미 아이디가 붙은 기록은 옮기지 않고, 그 계정의 오늘 기록이 따로 있으면 손님 기록은 그대로 둔다. 이름 규칙은 아래의 게임 랭킹과 같다.

형식이나 이름이 잘못됐거나 쿠키가 없거나 100번을 넘긴 추측은 400, 로그인해서 시작한 기록을 로그아웃하거나 다른 계정으로 이어서 추측하면 403, 날짜가 바뀌었거나 시작하지 않았거나 다른 화면과 겹친 추측, 맞히기 전이거나 로그인했거나 이미 아이디가 붙은 기록의 이름 등록은 409, 0.7초 안에 다시 보낸 추측은 429, 저장소 오류는 503과 함께 `error`를 반환한다.

## 혼자 하는 게임의 판 수

판이 시작될 때 `POST /api/auth/plays`로 `{ "game": "yacht" }`를 보내면 관리자 통계에 한 판을 더한다. 대전 게임은 서버가 직접 세므로 보내지 않는다. 프론트가 할 일과 호출할 위치는 [GAME-PLAYS.md](./GAME-PLAYS.md)에 있다.

## 다트, 요트 다이스, 숫자야구, 단어 맞추기 랭킹

| 요청 | 입력 | 응답 |
| --- | --- | --- |
| GET /api/auth/ranking?game=darts | `game`은 `darts`, `yacht`, `baseball`, `word` 중 하나 | 아래의 상태 |
| POST /api/auth/ranking | `{ "game": "darts", "scores": [50, 30, ...], "name": "졸린 수달" }` | 등록한 뒤의 상태와 `result` |

상태는 `{ username, admin, total, ranking }`다. `ranking`은 좋은 기록 순서로 100명까지이며, 내 기록은 100등 밖이어도 넣는다. 다트와 요트 다이스의 `score`는 점수라서 높을수록, 숫자야구와 단어 맞추기의 `score`는 걸린 시간(ms)이라서 짧을수록 좋다. 같은 기록은 먼저 올린 순서다. 항목은 `rank`, `name`, `member`(아이디로 올렸는지), `score`, `createdAt`(ms)이고 내 기록에만 `mine: true`가 있다. `result`는 내 항목에 이번 점수를 저장했는지 알리는 `saved`를 더한 값이다. 같거나 더 좋은 기록이 이미 있으면 `saved`는 `false`이고 기록은 바뀌지 않는다.

`scores`는 다트면 던진 순서대로 9개, 요트 다이스면 족보 순서대로 12개, 숫자야구와 단어 맞추기면 걸린 시간(ms, 1 이상의 정수) 1개다. 합계와 보너스는 서버가 계산한다. 게임은 화면에서 진행하므로 서버는 나올 수 있는 기록인지만 확인한다. 요청을 직접 만들어 보내는 것은 막지 못한다.

로그인했으면 `name`을 보내지 않고 아이디로 올린다. 로그인하지 않았으면 `name`이 필요하다. 한글, 영문, 숫자, 공백과 `_ . ! ? ~ -`로 1~12자다. 손님은 HttpOnly 쿠키 `flow_ranking`과 이름으로 구분하고 DB에는 쿠키의 해시만 저장한다.

게임, 이름, 점수가 잘못됐거나 합계가 0점이거나 손님에게 쿠키가 없으면 400, 관리자의 등록은 403, `name`이 로그인 상태와 맞지 않으면 409, 저장소 오류는 503과 함께 `error`를 반환한다.
