import { useContext } from "react";
import { SoloDesktop } from "./SoloPC";
import { useState } from "react";
import { categories, emptyScores, roll, totals } from "../../../server/games/yachtRules.mjs";
import type { YachtScores } from "../types";
import type { RankProps } from "./RankingScreen";
import { SoloResult } from "./SoloResult";
import { saveRecord, useRankingAtEnd } from "./soloRecords";
import { yachtHint, YachtTable } from "./YachtGame";

const one = () => Math.floor(Math.random() * 6) + 1;
const fresh = { dice: [] as number[], kept: [] as boolean[], rolls: 0 };
const start = () => ({ ...fresh, scores: emptyScores() as YachtScores });

// 혼자서는 승패 없이 합계만 기록한다.
export function SoloYacht(rank: RankProps) {
  const desktop = useContext(SoloDesktop);
  const [game, setGame] = useState(start);
  const [best, setBest] = useState(false);
  const { dice, kept, rolls, scores } = game;
  const over = !scores.includes(null);
  const { total } = totals(scores);
  useRankingAtEnd(over, () => rank.onRank(scores as number[], total));

  function score(category: number) {
    const next = scores.map((old, i) => i === category ? categories[category].points(dice) : old);
    setGame({ ...fresh, scores: next });
    if (!next.includes(null)) setBest(saveRecord("yacht", totals(next).total));
  }

  return <section className={"game-panel yacht-game" + (over ? " over" : "")}>
    {over && <div className="game-title"><p className="pen">결과</p><h2 role="status">{total}점이다냥!</h2></div>}
    {desktop && !over && <div className="pc-turn">
      <h2>{!rolls ? "주사위를 굴려요" : rolls === 3 ? "족보를 골라요" : "남길 주사위를 골라요"}</h2>
      <span>{scores.filter(s => s !== null).length + 1} / {scores.length}턴</span>
    </div>}
    <YachtTable dice={dice} kept={kept} rolls={rolls} scores={[scores]} mine={0} turn={0} ready={!over} over={over}
      onRoll={keep => { const next = roll(dice, rolls, keep, one); if (next) setGame({ dice: next, kept: rolls ? keep : [], rolls: rolls + 1, scores }); }}
      onScore={score} />
    {over ? <SoloResult kind="yacht" value={total} fresh={best} rank={{ ...rank, scores: scores as number[] }}
      again={() => { setGame(start()); setBest(false); }} />
      : <p className="yacht-hint" role="status">{yachtHint(rolls)}</p>}
  </section>;
}
