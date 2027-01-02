import { useMemo, useState } from "react";
import { land } from "../../../server/games/darts.mjs";
import rules from "../../../server/games/rules.json";
import { Dartboard, useFlight, useThrow } from "./DartsGame";
import type { RankProps } from "./RankingDialog";
import { SoloResult } from "./SoloResult";
import { saveRecord } from "./soloRecords";

const ROUNDS = rules.darts.soloRounds; // 둘이 할 때처럼 3발씩 세 번 던진다.
const perRound = rules.darts.throws;
type Landed = { x: number; y: number; score: number };
const sum = (throws: Landed[]) => throws.reduce((total, { score }) => total + score, 0);

export function SoloDarts(rank: RankProps) {
  const [throws, setThrows] = useState<Landed[]>([]);
  const scores = useMemo(() => throws.map(({ score }) => score), [throws]);
  const [fresh, setFresh] = useState(false);
  const [weak, warn] = useState(false);
  const flying = useFlight(throws.length);
  const over = throws.length === ROUNDS * perRound;
  const ready = !over && !flying;
  const hand = useThrow(ready, (vx, vy) => {
    const landed = land(vx, vy);
    if (!landed) return warn(true);
    const next = [...throws, landed];
    warn(false);
    setThrows(next);
    if (next.length === ROUNDS * perRound) setFresh(saveRecord("darts", sum(next)));
  }, () => warn(true));

  const shown = flying ? throws.slice(0, -1) : throws;
  const last = shown.at(-1);
  // 세 발을 던지면 과녁을 비우되, 다음 다트를 던질 때까지는 남겨 둔다.
  const round = Math.max(0, Math.ceil(throws.length / perRound) - 1);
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
    <Dartboard throws={throws.slice(round * perRound).map(one => ({ ...one, mine: true }))} flying={flying} ready={ready} hand={!over} {...hand} />
    {over && !flying ? <SoloResult kind="darts" value={sum(throws)} fresh={fresh} rank={{ ...rank, scores }}
      again={() => { setThrows([]); setFresh(false); }} />
      : <p role="status">{weak ? "위로 더 빠르게 쓸어 주세요." : flying ? "어디에 꽂힐까요?"
        : last ? last.score ? last.score + "점! 합계 " + sum(shown) + "점" : "빗나갔어요!" : "다트를 잡고 위로 쓸어 던져요."}</p>}
  </section>;
}
