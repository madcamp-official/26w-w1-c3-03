import { RouletteTabs } from "./RouletteTabs";
import { outings } from "./lunchData";
import { lunchArt } from "../preload";
import { useState } from "react";
import type { GameAction, SharedWheelGame } from "../types";
import { asMeal, MenuPicker } from "./MenuPicker";
import { Cat } from "../Cats";

function CandidateIcon({ name }: { name: string }) {
  const activity = outings.find(item => item.name === name);
  return activity ? <b aria-hidden="true">{activity.icon}</b> :
    <img src={lunchArt(asMeal(name).icon)} alt="" draggable={false} />;
}

export function SharedWheel({ game, play, archived, menu }: {
  game: SharedWheelGame; play: (action: GameAction) => void; archived?: boolean; menu: () => void;
}) {
  const [outing, setOuting] = useState(false);
  const [items, change] = useState<string[]>([]);
  const ready = game.items.length === 6;
  const over = game.phase === "over";
  const spinning = !over && game.index !== undefined;
  const rotation = game.index == null ? 0 : 1800 - game.index * 60;
  const winner = over && game.index !== undefined ? game.items[game.index] : "";
  const shared = winner && game.items.filter(value => value.toLowerCase() === winner.toLowerCase()).length === 2;
  return <section className="game-panel food-game">
    <h2 role="status">{over ? winner + "!" : spinning ? "과연 오늘은?" : ready ? "둘이 고른 여섯 칸" :
      game.mineReady ? "상대를 기다리는 중" : "같이 돌릴 후보 3개"}</h2>
    {ready ? <>
      <div className="wheel many shared-disc" aria-label="두 사람의 룰렛">
        <div className="wheel-clip">
          <div className={"menu-disc" + (spinning ? " rolling" : "")}
            style={{ transform: "rotate(" + rotation + "deg)" }}>
            {game.items.map((name, i) => <span key={i} title={name} className={over && i === game.index ? "chosen" : ""}
              style={{ transform: "rotate(" + i * 60 + "deg) translateY(-34cqw) rotate(" + (-i * 60 - rotation) + "deg)" }}>
                <CandidateIcon name={name} />
                <em>{name}</em>
              </span>)}
          </div>
        </div>
        <div className="hub"><Cat variant="chef" /></div>
        <img className="pin" src="/lunch/pin.svg" alt="" draggable={false} />
      </div>
      <small>{over ? shared ? "둘 다 고른 후보예요!" : "오늘은 이걸로 결정!" :
        spinning ? "같은 결과가 두 화면에 나와요" : "둘 다 고른 후보는 당첨 확률이 두 배!"}</small>
    </> : game.mineReady ? <>
      <Cat variant="chef" />
      <strong>{items.join(" · ")}</strong>
      <small>둘 다 확정하면 룰렛이 열려요.</small>
    </> : <>
      <small className="selection-note">{items.length ? items.join(" · ") :
        game.partnerReady ? "상대가 다 골랐어요!" : "각자 3개씩, 두 탭에서 섞어 골라도 돼요."}</small>
      <RouletteTabs outing={outing} select={setOuting} />
      <MenuPicker key={String(outing)} outing={outing} selected={items} change={change} limit={3} />
    </>}
    {!archived && <div className="game-actions">
      {over ? <>
        <button onClick={menu}>게임 선택</button>
        <button onClick={() => play({ action: "invite", kind: "wheel" })}>다시 고르기</button>
      </> : <>
        {!spinning && <button onClick={() => play({ action: "resign" })}>그만하기</button>}
        {ready ? <button disabled={spinning} onClick={() => play({ action: "spin" })}>{spinning ? "돌아가는 중…" : "같이 돌리기"}</button> :
          game.mineReady ? <button onClick={() => play({ action: "editMenus" })}>다시 고르기</button> :
          <button disabled={items.length !== 3} onClick={() => play({ action: "submitMenus", items })}>
            {"후보 확정 " + items.length + "/3"}
          </button>}
      </>}
    </div>}
  </section>;
}
