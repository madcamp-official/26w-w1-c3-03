import { useSyncExternalStore, type ReactNode } from "react";
import catalog from "../../../server/catalog.json";
import { categories, ROLLS } from "../../../server/games/yachtRules.mjs";
import type { YachtGame } from "../types";
import { GameSticker } from "./GameSticker";
import { useSecondsLeft } from "./useSecondsLeft";
import { roundOf } from "./YachtGame";
import "./duoYacht.css";

const wide = matchMedia("(min-width: 960px) and (min-height: 580px) and (any-pointer: fine)");
function subscribe(update: () => void) {
  wide.addEventListener("change", update);
  return () => wide.removeEventListener("change", update);
}
export const useWideYacht = () => useSyncExternalStore(subscribe, () => wide.matches);

export type Duo = {
  game: YachtGame & { mine: 1 | 2 };
  partner: string;
  hint: string;
  resigning: boolean;
  resign: (next: boolean) => void;
  confirm: () => void;
};

function TurnClock({ game }: { game: YachtGame }) {
  const seconds = useSecondsLeft(game.turnEndsAt, game.turnRemainingMs);
  const limit = catalog.turnSeconds.yacht;
  return <div className="duo-clock" data-urgent={seconds <= 3}>
    <span role="timer">{seconds}초</span>
    <div><i style={{ width: Math.min(1, seconds / limit) * 100 + "%" }} /></div>
  </div>;
}

function equation(index: number, dice: number[]) {
  const groups = [...new Set(dice)].sort((a, b) => b - a)
    .map(value => [value, dice.filter(n => n === value).length]);
  return categories[index].name === "풀하우스" ? groups.map(([v, count]) => v + " × " + count).join(" + ") : categories[index].hint;
}

// 고른 족보를 보여 주는 줄. 고르기 전에는 children을 안내로 쓴다.
export function TurnDetail({ dice, selected, children }: {
  dice: number[]; selected?: number; children: ReactNode;
}) {
  return <div className="duo-detail" role="status">
    {selected !== undefined ? <>
      <span>선택</span><b>{categories[selected].name}</b>
      <small>{equation(selected, dice)}</small><strong>{categories[selected].points(dice)}점</strong>
    </> : children}
  </div>;
}

export function DuoTurn({ duo, selected }: { duo: Duo; selected?: number }) {
  const { game, partner, hint, resigning, resign, confirm } = duo;
  const { mine, turn, rolls, dice, scores } = game;
  const myTurn = mine === turn;
  return <>
    <div className="duo-heading">
      <GameSticker kind="yacht" /><strong>요트 다이스</strong>
      <button onClick={() => resign(true)} disabled={resigning}>기권</button>
    </div>
    <div className="duo-turn">
      <span className="yacht-pill">{roundOf(scores)}/{categories.length}턴</span>
      <h2 role="status">{myTurn ? "내 차례다냥!" : partner + " 차례다냥!"}</h2>
      <span className="duo-hint" role="status">{!resigning && hint}</span>
      <span className="yacht-pill">굴림 {rolls} / {ROLLS}</span>
      <TurnClock game={game} />
    </div>
    {resigning ? <div className="duo-detail" role="status">기권하면 이번 판은 패배로 끝나요.</div>
      : <TurnDetail dice={dice} selected={selected}>
        {myTurn ? "족보를 선택하면 점수가 여기에 보여요." : "먼저 굴린 주사위를 함께 볼 수 있어요."}
      </TurnDetail>}
    {resigning && <div className="duo-prompt">
      <button onClick={() => resign(false)}>계속하기</button><button onClick={confirm}>기권하기</button>
    </div>}
  </>;
}
