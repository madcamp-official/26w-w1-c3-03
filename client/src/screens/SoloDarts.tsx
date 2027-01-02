import { useEffect, useMemo, useState } from "react";
import { land } from "../../../server/games/darts.mjs";
import rules from "../../../server/games/rules.json";
import { Dartboard, useFlight, useThrow } from "./DartsGame";
import type { RankProps } from "./RankingScreen";
import { useSoloScale } from "./SoloPC";
import { SoloResult } from "./SoloResult";
import { bestRecord, reportPlay, saveRecord, useRankingAtEnd } from "./soloRecords";

const ROUNDS = rules.darts.soloRounds; // 둘이 할 때처럼 3발씩 세 번 던진다.
const perRound = rules.darts.throws;
type Landed = { x: number; y: number; score: number };
const sum = (throws: Landed[]) => throws.reduce((total, { score }) => total + score, 0);

export function SoloDarts(rank: RankProps) {
  const scale = useSoloScale();
  const desktop = !!scale;
  const [previous, setPrevious] = useState(() => bestRecord("darts"));
  const [throws, setThrows] = useState<Landed[]>([]);
  const scores = useMemo(() => throws.map(({ score }) => score), [throws]);
  const [fresh, setFresh] = useState(false);
  const [weak, warn] = useState(false);
  const flying = useFlight(throws.length);
  const over = throws.length === ROUNDS * perRound;
  useEffect(() => reportPlay("darts"), []);
  useRankingAtEnd(over && !flying, () => rank.onRank(scores, sum(throws)));
  const ready = !over && !flying;
  const hand = useThrow(ready, (vx, vy) => {
    const landed = land(vx, vy);
    if (!landed) return warn(true);
    const next = [...throws, landed];
    warn(false);
    setThrows(next);
    if (next.length === ROUNDS * perRound) setFresh(saveRecord("darts", sum(next)));
  }, () => warn(true), scale || 1);

  const shown = flying ? throws.slice(0, -1) : throws;
  const last = shown.at(-1);
  // 세 발을 던지면 과녁을 비우되, 다음 다트를 던질 때까지는 남겨 둔다.
  const round = Math.max(0, Math.ceil(throws.length / perRound) - 1);
  const board = <Dartboard desktop={desktop} throws={throws.slice(round * perRound).map(one => ({ ...one, mine: true }))}
    flying={flying} ready={ready} hand={!over} {...hand} />;
  const result = over && !flying;
  const retry = <SoloResult kind="darts" value={sum(throws)} fresh={fresh} rank={{ ...rank, scores }}
    again={() => { setPrevious(bestRecord("darts")); setThrows([]); setFresh(false); reportPlay("darts"); }} />;
  if (desktop) {
    const total = sum(shown);
    const rounds = Array.from({ length: ROUNDS }, (_, i) => shown.slice(i * perRound, (i + 1) * perRound));
    const count = ROUNDS * perRound;
    return <section className="pc-darts">
      {board}
      {result && <div className="pc-last">마지막 세 발　{scores.slice(-perRound).join(" + ")}</div>}
      <aside className={result ? "pc-final" : ""}>
        {result ? <div className="pc-trophy" role="status">
          <h2>{fresh ? previous ? "최고 기록을 깼다냥!" : "첫 기록이다냥!" : "모두 던졌다냥!"}</h2>
          <strong>{total}점</strong>
          {previous !== undefined && <p>{fresh ? "이전 최고 기록보다 " + (total - previous) + "점 높아요" : "최고 기록 " + previous + "점"}</p>}
        </div> : <>
          <h2>가운데를 노려라냥!</h2><p>{count}발을 던져 점수를 모아요.</p>
          <div className="pc-score">
            <span>현재 점수<strong>{total}점</strong></span>
            <span>{shown.length + 1} / {count}발
              <span>{Array.from({length: count}, (_,i) => <i key={i} data-step={Math.sign(i - shown.length)} />)}</span>
            </span>
          </div>
        </>}
        <div className="pc-rounds">
          {rounds.map((group,i) => <div key={i} data-lit={result ? sum(group) === Math.max(...rounds.map(sum)) : Math.floor(shown.length / perRound) === i}>
            {i+1}라운드
            {!result && <span>{Array.from({length: perRound}, (_,j) => <i key={j}>{group[j]?.score ?? "–"}</i>)}</span>}
            <b>{group.length ? sum(group) + "점" : "–"}</b>
          </div>)}
        </div>
        {result ? retry : <p className="pc-tip" role="status">{weak ? "위로 더 빠르게 쓸어 주세요." : flying ? "어디에 꽂힐까요?"
          : last ? last.score ? last.score + "점! 합계 " + total + "점" : "빗나갔어요!" : "다트를 잡고 위로 쓸어 던져요."}</p>}
      </aside>
    </section>;
  }
  return <section className="game-panel darts-game">
    <div className="game-title"><p className="pen">{Math.min(ROUNDS * perRound, shown.length + (over ? 0 : 1))} / {ROUNDS * perRound}발 · 합계 {sum(shown)}점</p>
      <h2 role="status">{flying ? "슝~" : over ? sum(throws) + "점이다냥!" : "가운데를 노려라냥!"}</h2></div>
    <div className="players darts-scores">
      {Array.from({ length: ROUNDS }, (_, i) => {
        const scores = shown.slice(i * perRound, (i + 1) * perRound);
        return <div key={i} className={!over && Math.floor(shown.length / perRound) === i ? "active" : ""}>
          <span>{i + 1}라운드</span><b>{sum(scores)}점</b>
          <small>{Array.from({ length: perRound }, (_, n) => scores[n]?.score ?? "·").join(" ")}</small>
        </div>;
      })}
    </div>
    {board}
    {result ? retry
      : <p role="status">{weak ? "위로 더 빠르게 쓸어 주세요." : flying ? "어디에 꽂힐까요?"
        : last ? last.score ? last.score + "점! 합계 " + sum(shown) + "점" : "빗나갔어요!" : "다트를 잡고 위로 쓸어 던져요."}</p>}
  </section>;
}
