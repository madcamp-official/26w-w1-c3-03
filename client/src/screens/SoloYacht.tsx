import { useState } from "react";
import { categories, emptyScores, roll, totals } from "../../../server/games/yachtRules.mjs";
import type { YachtScores } from "../types";
import { SoloResult } from "./SoloResult";
import { saveRecord } from "./soloRecords";
import { COUNT, yachtHint, YachtTable } from "./YachtGame";

const one = () => Math.floor(Math.random() * 6) + 1;
const fresh = { dice: [] as number[], kept: [] as boolean[], rolls: 0 };
const start = () => ({ ...fresh, scores: emptyScores() as YachtScores });

// 혼자서는 승패 없이 합계만 기록한다.
export function SoloYacht() {
  const [game, setGame] = useState(start);
  const [best, setBest] = useState(false);
  const { dice, kept, rolls, scores } = game;
  const round = scores.filter(score => score !== null).length;
  const over = round === COUNT;
  const { total } = totals(scores);

  function score(category: number) {
    const next = scores.map((old, i) => i === category ? categories[category].points(dice) : old);
    setGame({ ...fresh, scores: next });
    if (!next.includes(null)) setBest(saveRecord("yacht", totals(next).total));
  }

  return <section className={"game-panel yacht-game" + (over ? " over" : "")}>
    <div className="game-title"><p className="pen">{over ? "결과" : round + 1 + " / " + COUNT}</p>
      <h2 role="status">{over ? total + "점이다냥!" : "지금까지 " + total + "점"}</h2></div>
    <YachtTable dice={dice} kept={kept} rolls={rolls} scores={scores} ready={!over}
      onRoll={keep => { const next = roll(dice, rolls, keep, one); if (next) setGame({ dice: next, kept: rolls ? keep : [], rolls: rolls + 1, scores }); }}
      onScore={score} />
    {over ? <SoloResult kind="yacht" value={total} fresh={best} again={() => { setGame(start()); setBest(false); }} />
      : <p className="yacht-hint" role="status">{yachtHint(rolls)}</p>}
  </section>;
}
