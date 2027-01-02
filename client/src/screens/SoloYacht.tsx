import { useEffect, useState } from "react";
import { categories, emptyScores, roll, ROLLS, totals } from "../../../server/games/yachtRules.mjs";
import type { YachtGame, YachtScores } from "../types";
import type { RankProps } from "./RankingScreen";
import { useSoloScale } from "./SoloPC";
import { SoloResult, Trophy, YachtSummary } from "./SoloResult";
import { bestRecord, reportPlay, saveRecord, useRankingAtEnd } from "./soloRecords";
import { roundOf, yachtHint, YachtTable } from "./YachtGame";

const one = () => Math.floor(Math.random() * 6) + 1;
const fresh = { dice: [] as number[], kept: [] as boolean[], rolls: 0 };
const start = () => ({ ...fresh, scores: emptyScores() as YachtScores, last: undefined as YachtGame["last"] });

// 혼자서는 승패 없이 합계만 기록한다.
export function SoloYacht(rank: RankProps) {
  const pc = !!useSoloScale();
  const [game, setGame] = useState(start);
  const [previous, setPrevious] = useState(() => bestRecord("yacht"));
  const [best, setBest] = useState(false);
  const { dice, kept, rolls, scores, last } = game;
  const over = !scores.includes(null);
  const { total } = totals(scores);
  useEffect(() => reportPlay("yacht"), []);
  useRankingAtEnd(over, () => rank.onRank(scores as number[], total));

  function score(category: number) {
    const next = scores.map((old, i) => i === category ? categories[category].points(dice) : old);
    setGame({ ...fresh, scores: next, last: { player: 1, category, points: next[category]!, dice } });
    if (!next.includes(null)) setBest(saveRecord("yacht", totals(next).total));
  }

  const pills = [roundOf([scores]) + "/" + scores.length + "턴", "굴림 " + rolls + " / " + ROLLS]
    .map(text => <span key={text} className="yacht-pill">{text}</span>);
  const done = scores.length + "턴 완료!";
  return <section className={(pc ? "pc-yacht" : "game-panel") + " yacht-game" + (over ? " over" : "")}>
    {over ? pc ? <Trophy total={total} fresh={best} previous={previous} done={done} />
      : <YachtSummary total={total} title={best ? "최고 기록 갱신!" : done} />
      : pc && <div className="pc-turn"><h2>족보를 채워라냥!</h2>{pills}</div>}
    <YachtTable pc={pc} dice={dice} kept={kept} rolls={rolls} scores={[scores]} names={["나"]} last={last} mine={0} turn={0} ready={!over} over={over}
      onRoll={keep => { const next = roll(dice, rolls, keep, one); if (next) setGame({ dice: next, kept: rolls ? keep : [], rolls: rolls + 1, scores, last }); }}
      onScore={score} />
    {over ? <SoloResult kind="yacht" value={total} rank={{ ...rank, scores: scores as number[] }}
      again={() => { setPrevious(bestRecord("yacht")); setGame(start()); setBest(false); reportPlay("yacht"); }} />
      : !pc && <p className="yacht-hint" role="status">{pills[0]}{yachtHint(rolls)}{pills[1]}</p>}
  </section>;
}
