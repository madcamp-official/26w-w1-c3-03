# 미니게임 플레이 통계

미니게임을 **몇 판 시작했는지** 세어 관리자 페이지에 보여준다. 날짜, 대전/솔로, 게임별로 나눈다. 누가 했는지는 저장하지 않으므로 몇 명이 했는지는 알 수 없다.

| 구분 | 누가 세나 | 언제 세나 | 상태 |
|---|---|---|---|
| 대전 (`duel`) | 서버 | 상대가 초대를 수락해 게임이 시작될 때 | 운영 적용 완료. 프론트 작업 없음 |
| 솔로 (`solo`) | 프론트가 서버에 알림 | 판이 시작될 때 | 구현 완료 |

솔로 게임은 브라우저 안에서만 진행되어 서버가 시작을 알 수 없다. 그래서 프론트가 알려 줘야 한다.

## 한눈에 보는 할 일

### 프론트

- [x] 판 시작을 알리는 함수 추가 (`soloRecords.ts`의 `reportPlay`)
- [x] 솔로 게임 6개의 시작 지점에서 호출
- [x] 게임마다 한 판에 한 번만 보내는지 확인

대전 게임과 관리자 페이지는 고칠 것이 없다.

### 백엔드

- [x] `game_plays` 테이블과 저장소 (SQLite, 단일 DynamoDB, 분리 DynamoDB)
- [x] 대전 게임 집계
- [x] 솔로 집계 API
- [x] 관리자 통계 API와 관리자 페이지 표시
- [x] 이전·되돌리기 도구 반영
- [x] 개발 테이블 `flowcat-game-plays-dev` 생성과 통합 테스트
- [x] 운영 테이블 `flowcat-game-plays-prod` 생성 (2027-01-02)
- [x] EC2 정책에 새 테이블 추가 (2027-01-02)
- [x] main에 병합해 배포 (2027-01-02, PR #34)
- [x] 운영에서 대전 집계 확인 (2027-01-02, 다트 1판)
- [ ] 프론트 연결 후 운영에서 솔로 집계 확인

백엔드는 배포했고 프론트도 연결했다. 프론트를 배포하기 전까지 솔로는 0판으로 나온다.

---

## 프론트 안내

### API

```http
POST /api/auth/plays
Content-Type: application/json

{ "game": "yacht" }
```

`game`은 `tic`, `gomoku`, `baseball`, `word`, `darts`, `yacht` 중 하나다. `SoloKind`와 같다. 로그인하지 않아도 된다.

| 응답 | 뜻 |
|---|---|
| 200 `{ "ok": true }` | 셌다 |
| 400 | 모르는 게임이거나 솔로로 할 수 없는 게임 |
| 415 | `Content-Type`이 JSON이 아님 |
| 429 | 같은 주소에서 1분에 120번을 넘김 |
| 503 | 저장하지 못함 |

**응답은 확인하지 않아도 된다.** 실패해도 게임을 막거나 안내 문구를 띄우지 않고, 다시 보내지도 않는다. 통계가 한 판 빠질 뿐이다.

### 예시 함수

```ts
import type { SoloKind } from "./soloRecords"; // 실제 위치에 맞춘다

// 통계용이라 결과를 기다리지 않고, 실패해도 게임에 영향을 주지 않는다.
export function reportPlay(game: SoloKind) {
  fetch("/api/auth/plays", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ game }),
    keepalive: true,
  }).catch(() => {});
}
```

### 호출할 위치

| 파일 | 판이 시작되는 때 | 권하는 방법 |
|---|---|---|
| `SoloBoard.tsx` (틱택토, 오목) | `BoardRun`이 처음 열릴 때와 "다음 판"을 누를 때 | `BoardRun` 안에서 `useEffect(() => reportPlay(kind), [round])` |
| `SoloGuess.tsx` (숫자야구, 단어 맞추기) | 정답이 준비되어 `round`가 생길 때 | `useEffect(() => { if (timed && round) reportPlay(kind); }, [round])` |
| `SoloDarts.tsx` | 화면이 열릴 때와 "다시 하기"를 누를 때 | `useEffect(() => reportPlay("darts"), [])`와 `again` 안에서 호출 |
| `SoloYacht.tsx` | 화면이 열릴 때와 "다시 하기"를 누를 때 | `useEffect(() => reportPlay("yacht"), [])`와 `again` 안에서 호출 |

주의할 점:

- **대기 화면의 숫자야구는 세지 않는다.** `WaitingGame.tsx`도 `SoloGuess`를 쓰지만 `rank`를 넘기지 않는다. 위 예시의 `timed` 조건이 이 경우를 걸러낸다.
- **`SoloScreen.tsx`의 `again`에는 넣지 않는다.** 랭킹 화면에서 다시 하면 `key={round}`가 바뀌어 게임이 새로 열리고, 그때 이미 한 번 센다.
- 오목은 제한 시간을 고른 뒤 `BoardRun`이 열릴 때 센다.
- 오늘의 단어는 세지 않는다. 참여 기록이 `daily_plays`에 따로 있다.
- 개발 서버에서는 `StrictMode` 때문에 화면이 열릴 때 두 번 보낼 수 있다. 배포한 화면에서는 한 번만 보낸다.

### 확인 방법

배포용으로 빌드한 화면에서 개발자 도구의 네트워크 탭을 열고 `plays` 요청을 센다.

1. 게임을 열면 1번, 다시 하기나 다음 판을 누를 때마다 1번 늘어난다.
2. 대기 화면의 숫자야구와 오늘의 단어에서는 요청이 없다.
3. 서버를 끄거나 요청을 막아도 게임은 그대로 진행된다.

---

## 백엔드 안내

### 저장 구조

`game_plays`는 날짜, 방식, 게임마다 한 줄이고 `plays`를 1씩 늘린다.

| 필드 | 예시 | 뜻 |
|---|---|---|
| `day` | `2027-01-02` | 한국 시간 날짜 |
| `mode` | `duel`, `solo` | 대전 또는 솔로 |
| `game` | `yacht`, `word` | 게임 |
| `plays` | `12` | 시작한 판 수 |

SQLite의 기본 키는 `(day, mode, game)`이다. DynamoDB는 키를 두 개까지만 쓸 수 있어 파티션 키는 `day`, 정렬 키는 둘을 합친 `mode_game`(`duel#yacht`)이다. `mode`와 `game`은 따로도 저장한다.

세는 게임의 목록은 [playedGames.mjs](./games/playedGames.mjs)에 있다. **새 게임을 추가하면 이 목록과 `admin-client.js`의 게임 이름도 함께 고친다.**

### 세는 규칙

- 같은 상대와 다시 하는 것도 새 초대를 수락하면 한 판이다. 거절하거나 취소한 초대는 세지 않는다.
- 도중에 그만둔 판도 센다.
- 대전 집계를 저장하지 못해도 게임은 그대로 진행한다.
- 솔로는 브라우저가 보내는 값이라 꾸며 낼 수 있다. 1분 횟수만 제한하므로 참고용으로 본다.
- 통계는 배포한 날부터 쌓인다. 그 전의 횟수는 알 수 없다.

### 관리자 통계

`GET /api/auth/admin/dashboard?view=overview&days=7`의 응답에 `plays`가 추가된다. 최대 15초 전 값일 수 있다. 0판인 게임은 들어 있지 않다.

```json
{ "plays": [{ "day": "2027-01-02", "mode": "duel", "game": "yacht", "plays": 12 }] }
```

관리자 페이지에는 게임별 대전·솔로 판 수 표가 나오고, 일별 그래프와 상세 표, CSV에도 대전·솔로 판 수가 추가된다.

### 배포 순서

서버는 시작할 때 분리 테이블이 모두 있는지 검사한다. **운영 테이블과 권한 없이 배포하면 서버가 시작되지 않는다.** 아래 순서는 2027-01-02에 모두 끝냈다.

1. `prepare-split-production.mjs --action apply`로 없는 운영 테이블을 만들고 `verify`로 확인한다.
2. `--action policy`의 출력으로 EC2 역할의 `FlowcatDynamoDBSplitProdAccess` 정책을 갱신한다.
3. main에 병합해 배포한다.
4. 대전 게임을 한 판 시작하고 관리자 페이지의 숫자가 1 늘어나는지 확인한다.

자세한 명령은 [SPLIT-PRODUCTION-READY.md](./ops/SPLIT-PRODUCTION-READY.md)에 있다.
