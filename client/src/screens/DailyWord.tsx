import { useContext } from "react";
import { SoloDesktop, DesktopGuess } from "./SoloPC";
import { useEffect, useRef, useState } from "react";
import { requestJson } from "../request";
import type { Guess } from "../types";
import { RankingForm } from "./RankingForm";
import { Answer, Records, useGuess } from "./GuessGame";

const WAIT = 800; // 서버는 0.7초 안에 다시 보낸 추측을 받지 않는다.

type Result = { solvedAt: number; elapsed: number; tries: number };
type Entry = Result & { rank: number; name: string; member: boolean; mine?: boolean };
type Daily = {
  day: string; username: string | null; admin: boolean;
  total: number; started: number; ranking: Entry[]; // 맞힌 사람 수, 시작한 사람 수
  // 관리자와 아직 이름을 등록하지 않은 손님(unnamed)은 맞혀도 등수가 없다.
  play: { guesses: Guess[]; answer?: string; result?: (Entry | (Result & { rank: null })) & { unnamed?: boolean } } | null;
};

const clock = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", timeStyle: "medium" });
function formatElapsed(ms: number) {
  const seconds = Math.max(1, Math.floor(ms / 1000));
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60];
  return hours ? hours + "시간 " + minutes + "분" : (minutes ? minutes + "분 " : "") + seconds % 60 + "초";
}

// 모두 같은 단어를 하루에 한 번 맞힌다. 판정과 기록은 서버가 하므로 새로고침해도 이어진다.
export function DailyWord() {
  const [daily, setDaily] = useState<Daily>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef(true);

  async function request(body?: object) {
    const { ok, data } = await requestJson("/api/auth/daily", "account", body && {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!ok) throw new Error(data.error);
    return data as Daily;
  }
  async function load() {
    setBusy(true);
    try {
      const next = await request();
      if (active.current) { setDaily(next); setNotice(""); }
    } catch { if (active.current) setNotice("오늘의 단어를 불러오지 못했어요."); }
    if (active.current) setBusy(false);
  }
  useEffect(() => {
    active.current = true;
    void load();
    return () => { active.current = false; };
  }, []);

  async function send(body: object) {
    setBusy(true);
    setNotice("");
    const waited = new Promise(resolve => setTimeout(resolve, WAIT));
    try {
      const next = await request(body);
      if (active.current) setDaily(next);
    } catch (error) {
      // 날짜가 바뀌었거나 응답만 못 받았을 수 있으므로 서버의 기록을 다시 읽는다.
      const message = error instanceof Error && /[가-힣]/.test(error.message) ? error.message : "연결이 불안정해요. 다시 시도해 주세요.";
      const next = await request().catch(() => undefined);
      if (active.current) { if (next) setDaily(next); setNotice(message); }
    }
    await waited;
    if (active.current) setBusy(false);
  }

  if (!daily) return <section className="game-panel daily">
    <p role={notice ? "alert" : "status"}>{notice || "불러오는 중이에요."}</p>
    {notice && <div className="game-actions"><button disabled={busy} onClick={load}>다시 시도</button></div>}
  </section>;

  const { day, play, username, admin } = daily;
  const result = play?.result;
  const [, month, date] = day.split("-").map(Number);
  const title = month + "월 " + date + "일의 단어";
  if (play && !play.answer) return <DailyGuess key={day} title={title} guesses={play.guesses} busy={busy} notice={notice}
    submit={text => send({ action: "guess", day, text })} />;

  return <section className="game-panel daily">
    <div className="game-title"><p className="pen">{title}</p>
      <h2 role="status">{!result ? "오늘의 단어는?" : result.rank ? result.rank + "등으로 맞혔다냥!" : "맞혔다냥!"}</h2></div>
    {result ? <>
      <Answer text={play!.answer!} />
      <p>{clock.format(result.solvedAt)} · {formatElapsed(result.elapsed)} · {result.tries}번 만에</p>
      {result.unnamed && <RankingForm busy={busy} submit={name => send({ action: "register", day, name })} />}
    </> : <>
      <p>모두 같은 단어를 하루에 한 번만 맞혀요.<br />새 단어는 밤 12시에 나와요.</p>
      <p className="daily-name">{admin ? "관리자는 랭킹과 정답률에 들어가지 않아요." : username ? <>랭킹에 내 아이디 <b>{username}</b>가 모두에게 보여요.</>
        : <>맞힌 뒤에 이름을 적고 등록하면 랭킹에 올라가요.<br />로그인하면 내 아이디로 바로 올라가요.</>}</p>
      <div className="game-actions"><button disabled={busy} onClick={() => send({ action: "start" })}>시작하기</button></div>
    </>}
    {notice && <p role="alert">{notice}</p>}
    <Rate solved={daily.total} started={daily.started} />
    <Ranking daily={daily} mine={result?.rank ? result : undefined} />
    {result && <p className="daily-next">내일 새로운 단어로 만나요.</p>}
  </section>;
}

function DailyGuess({ title, guesses, busy, notice, submit }: {
  title: string; guesses: Guess[]; busy: boolean; notice: string; submit: (text: string) => void;
}) {
  const guess = useGuess({ kind: "word", guesses, active: true, cooling: busy, onSubmit: submit });
  if (useContext(SoloDesktop)) return <DesktopGuess kind="word" guesses={guesses} guess={guess}
    busy={busy} notice={notice} clock={title.replace("의 단어", "")} />;
  return <section className="game-panel guess-game word">
    <div className="game-title"><p className="pen">{title}</p><h2 role="status">단어를 맞혀라냥!</h2></div>
    <p role="status">{guess.warning ?? (notice || guess.copy.hint)}</p>
    <Records kind="word" guesses={guesses} title="내 기록" empty={guess.copy.empty} />
    {guess.pad}
    <div className="game-actions"><button disabled={!guess.ready} onClick={guess.submit}>{busy ? "잠시만요" : guess.copy.submit}</button></div>
  </section>;
}

function Rate({ solved, started }: { solved: number; started: number }) {
  return <p className="daily-rate">오늘의 정답률 {started ? <><b>{Math.round(solved / started * 100)}%</b><small>{started}명 중 {solved}명</small></>
    : <small>아직 도전한 사람이 없어요</small>}</p>;
}

function Ranking({ daily: { ranking }, mine }: { daily: Daily; mine?: Entry }) {
  const shown = mine && mine.rank > ranking.length ? [...ranking, mine] : ranking;
  return <div className="daily-ranking">
    <b>오늘의 랭킹 <small>먼저 맞힌 순서</small></b>
    {shown.length ? <ol>
      {shown.map(({ rank, name, member, solvedAt, elapsed, tries, mine }) => <li key={rank} data-mine={mine}>
        <strong>{rank}등</strong><span>{name}{!member && <small className="guest">손님</small>}{mine && <small>나</small>}</span>
        <div>{clock.format(solvedAt)}<small>{formatElapsed(elapsed)} · {tries}번</small></div>
      </li>)}
    </ol> : <p>아직 랭킹에 오른 사람이 없어요.</p>}
  </div>;
}
