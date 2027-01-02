import { useEffect, useRef, useState } from "react";
import { requestJson } from "../request";
import { names } from "./GamePanel";
import { GameSticker } from "./GameSticker";
import { RankingForm } from "./RankingForm";
import { YachtSummary } from "./SoloResult";
import { useSoloScale } from "./SoloPC";
import { formatRecord, isTimed } from "./soloRecords";

export type RankedGame = "baseball" | "word" | "darts" | "yacht";
// 끝난 판을 랭킹으로 넘기는 값. scores는 서버가 합계를 확인할 다트나 족보별 점수이거나 걸린 시간(ms) 하나이고,
// registered는 이미 올린 판의 scores다.
export type RankProps = { registered?: number[]; onRank: (scores: number[], total: number) => void };

type Entry = { rank: number; name: string; member: boolean; score: number; createdAt: number; mine?: boolean };
type Ranking = { username: string | null; admin: boolean; total: number; ranking: Entry[]; result?: Entry & { saved: boolean } };

const date = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });

// 게임이 끝나면 바로 열리는 전체 화면. total은 이번 판의 점수나 걸린 시간이고, scores는 아직 올리지 않은 기록이다.
// 회원이면 열자마자 아이디로 올리고, 손님이면 이름을 적고 눌러야 올린다.
export function RankingScreen({ game, scores, total, onRegistered, again, close }: {
  game: RankedGame; scores?: number[]; total?: number; onRegistered: () => void; again: () => void; close: () => void;
}) {
  const desktopScale = useSoloScale();
  const scale = game === "yacht" ? 0 : desktopScale;
  const started = useRef(false);
  const [data, setData] = useState<Ranking>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function request(body?: object) {
    const { ok, data } = await requestJson("/api/auth/ranking" + (body ? "" : "?game=" + game), "account", body && {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!ok) throw new Error(data.error);
    return data as Ranking;
  }
  async function register(name?: string) {
    const next = await request({ game, scores, name });
    onRegistered();
    setData(next);
  }
  async function run(action: () => Promise<void>, failed: string) {
    setBusy(true);
    setNotice("");
    try { await action(); } catch (error) {
      const message = error instanceof Error && /[가-힣]/.test(error.message) ? error.message : failed;
      // 그사이 로그인하거나 로그아웃했을 수 있으므로 상태를 다시 읽는다.
      const next = await request().catch(() => undefined);
      if (next) setData(next);
      setNotice(message);
    }
    setBusy(false);
  }
  // 화면을 바로 닫아도 회원의 등록은 끝까지 진행한다.
  const load = () => run(async () => {
    const next = await request();
    setData(next);
    if (scores && next.username && !next.admin) await register();
  }, scores ? "기록을 올리지 못했어요." : "랭킹을 불러오지 못했어요.");
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load();
  }, []);

  const ended = total !== undefined;
  const waiting = !!scores && !data?.result; // 아직 올리지 않은 점수가 있다.
  // 손님은 이름마다 기록이 남으므로 이번 점수로 올린 것을 먼저 찾는다.
  const own = data?.ranking.filter(entry => entry.mine);
  const mine = data?.result ?? own?.find(entry => entry.score === total) ?? own?.[0];
  const title = ended && (waiting || !mine) ? scores && !data?.admin ? "랭킹에 도전이다냥!" : "수고했다냥!"
    : !mine ? "1등에 도전해 보자냥!"
    : ended && mine.score === total ? mine.rank + "등이다냥!" : "최고 기록은 " + mine.rank + "등이다냥!";
  const retry = notice && (!data || (waiting && data.username));
  return <main style={scale ? { zoom: scale } : undefined} className={scale ? "solo-pc" : "waiting-game solo solo-play"} data-kind={game}>
    <header>
      <h1><GameSticker kind={game} /><span>{names[game]} 랭킹</span></h1>
      <button onClick={close}><span aria-hidden="true">‹</span> {game === "yacht" && ended ? "족보 보기" : "돌아가기"}</button>
    </header>
    <section className="game-panel ranking-panel">
      {game === "yacht" && ended ? <YachtSummary total={total} title={title} /> :
        <div className="game-title">{ended && <p className="pen">이번 {isTimed(game) ? "기록" : "점수"} {formatRecord(game, total)}</p>}<h2 role="status">{title}</h2></div>}
      {total === 0 ? <p>0점은 랭킹에 올라가지 않아요.</p>
        : ended && data?.admin ? <p>관리자는 랭킹에 올라가지 않아요.</p>
        : waiting ? data && !data.username ? <RankingForm busy={busy} submit={name => run(() => register(name), "기록을 올리지 못했어요.")} />
          : data && !notice && <p>기록을 올리는 중이에요.</p>
        : mine && mine.score !== total && <p>내 최고 기록은 {formatRecord(game, mine.score)}{isTimed(game) ? "예요." : "이에요."}</p>}
      {notice && <p role="alert">{notice}</p>}
      <div className="daily-ranking">
        <b>전체 랭킹 <small>{isTimed(game) ? "빨리 맞힌 순서" : "같은 점수는 먼저 올린 순서"}</small></b>
        {data?.ranking.length ? <ol>
          {data.ranking.map(({ rank, name, member, score, createdAt, mine }) => <li key={rank} data-mine={mine}>
            <strong>{rank}등</strong>
            <span>{name}{!member && <small className="guest">손님</small>}{mine && <small>나</small>}</span>
            <div>{formatRecord(game, score)}<small>{date.format(createdAt)}</small></div>
          </li>)}
        </ol> : <p role="status">{data ? "아직 등록한 사람이 없어요." : notice ? "" : "불러오는 중이에요."}</p>}
      </div>
      {(ended || retry) && <div className="game-actions">
        {retry && <button disabled={busy} onClick={load}>다시 시도</button>}
        {ended && <button onClick={again}>한 판 더</button>}
      </div>}
    </section>
  </main>;
}
