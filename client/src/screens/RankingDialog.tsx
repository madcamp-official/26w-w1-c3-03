import { useEffect, useRef, useState, type FormEvent } from "react";
import rules from "../../../server/games/rules.json";
import { cancelSheet, closeSheet } from "../motion";
import { requestJson } from "../request";
import { names } from "./GamePanel";
import "./ranking.css";

export type RankedGame = "darts" | "yacht";
// 끝난 판의 점수를 랭킹에 올리는 버튼이 쓰는 값. scores는 서버가 합계를 확인할 다트나 족보별 점수이고,
// registered는 이미 올린 판의 점수다.
export type RankProps = { registered?: number[]; onRank: (scores: number[], total: number) => void };

type Entry = { rank: number; name: string; member: boolean; score: number; createdAt: number; mine?: boolean };
type Ranking = { username: string | null; admin: boolean; total: number; ranking: Entry[]; result?: Entry & { saved: boolean } };

const NAME_KEY = "campfire.rankingName";
const date = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
function savedName() {
  try { return localStorage.getItem(NAME_KEY) ?? ""; } catch { return ""; }
}

// scores가 있으면 그 점수를 등록할 수 있고, 없으면 랭킹만 본다.
export function RankingDialog({ game, scores, total, onRegistered, onClose }: {
  game: RankedGame; scores?: number[]; total?: number; onRegistered: () => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef(true);
  const [data, setData] = useState<Ranking>();
  const [name, setName] = useState(savedName);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function request(body?: object) {
    const { ok, data } = await requestJson("/api/auth/ranking" + (body ? "" : "?game=" + game), "account", body && {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!ok) throw new Error(data.error);
    return data as Ranking;
  }
  async function load() {
    setBusy(true);
    try {
      const next = await request();
      if (active.current) { setData(next); setNotice(""); }
    } catch { if (active.current) setNotice("랭킹을 불러오지 못했어요."); }
    if (active.current) setBusy(false);
  }
  useEffect(() => {
    active.current = true;
    if (!dialog.current?.open) dialog.current?.showModal();
    void load();
    return () => { active.current = false; };
  }, []);

  const username = data?.username;
  async function register(event: FormEvent) {
    event.preventDefault();
    if (busy || !scores) return;
    setBusy(true);
    setNotice("");
    try {
      const next = await request({ game, scores, ...(!username && { name }) });
      if (!username) try { localStorage.setItem(NAME_KEY, name.trim()); } catch { /* 다음에 다시 적으면 된다. */ }
      onRegistered();
      if (active.current) setData(next);
    } catch (error) {
      const message = error instanceof Error && /[가-힣]/.test(error.message) ? error.message : "연결이 불안정해요. 다시 시도해 주세요.";
      // 그사이 로그인하거나 로그아웃했을 수 있으므로 상태를 다시 읽는다.
      const next = await request().catch(() => undefined);
      if (active.current) { if (next) setData(next); setNotice(message); }
    }
    if (active.current) setBusy(false);
  }

  const result = data?.result;
  return <dialog ref={dialog} className="ranking-dialog" aria-labelledby="ranking-title" onCancel={cancelSheet} onClose={onClose}>
    <header><h2 id="ranking-title">{names[game]} 랭킹</h2>
      <button type="button" onClick={() => closeSheet(dialog.current)}>닫기</button></header>
    {result ? <p className="ranking-result" role="status">{result.saved ? <><b>{result.rank}등</b>으로 등록했다냥!</>
      : <>이미 등록한 최고 기록 <b>{result.score}점</b>({result.rank}등)이 있어요.</>}</p>
      : data && scores && (data.admin ? <p className="ranking-result">관리자는 랭킹에 등록할 수 없어요.</p>
        : <form className="ranking-form" onSubmit={register}>
          <p>이번 점수 <b>{total}점</b></p>
          {username ? <p className="ranking-name">내 아이디 <b>{username}</b></p>
            : <input value={name} onChange={event => setName(event.target.value)} maxLength={rules.ranking.maxLength} required
              aria-label="랭킹에 올릴 이름" placeholder="랭킹에 올릴 이름" autoComplete="off" enterKeyHint="done" />}
          <button disabled={busy || (!username && !name.trim())}>{busy ? "잠시만요" : "등록"}</button>
          <small>{username ? "아이디가 랭킹에서 모두에게 보여요." : "이름은 모두에게 보여요. 로그인하고 게임하면 내 아이디로 올라가요."}</small>
        </form>)}
    {notice && <p className="ranking-notice" role="alert">{notice}{!data && <button type="button" disabled={busy} onClick={load}>다시 시도</button>}</p>}
    <div className="daily-ranking">
      <b>전체 랭킹 <small>같은 점수는 먼저 올린 순서</small></b>
      {data?.ranking.length ? <ol>
        {data.ranking.map(({ rank, name, member, score, createdAt, mine }) => <li key={rank} data-mine={mine}>
          <strong>{rank}등</strong>
          <span>{name}{!member && <small className="guest">손님</small>}{mine && <small>나</small>}</span>
          <div>{score}점<small>{date.format(createdAt)}</small></div>
        </li>)}
      </ol> : <p role="status">{data ? "아직 등록한 사람이 없어요." : notice ? "" : "불러오는 중이에요."}</p>}
    </div>
  </dialog>;
}
