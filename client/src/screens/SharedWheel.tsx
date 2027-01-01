import { useState } from "react";
import type { GameAction, SharedWheelGame } from "../types";
import { MenuPicker } from "./MenuPicker";
import { Cat } from "../Cats";

const dishes: Record<string, string> = {
  돈가스: "🍖", 쌀국수: "🍜", 비빔밥: "🍚", 햄버거: "🍔", 김치찌개: "🍲", 초밥: "🍣",
  파스타: "🍝", 피자: "🍕", 제육덮밥: "🍛", 부대찌개: "🥘", 타코: "🌮", 우동: "🍜",
  김밥: "🍙", 냉면: "🍜", 닭갈비: "🍗", 떡볶이: "🍢", 라멘: "🍜", 볶음밥: "🍚",
  마라탕: "🥘", 치킨: "🍗", 순두부찌개: "🍲", 포케: "🥗", 제육볶음: "🥩", 설렁탕: "🍲",
  규동: "🍛", 도시락: "🍱", 토스트: "🍞", 샌드위치: "🥪", 샐러드볼: "🥗", 손칼국수: "🍜",
  솥밥: "🍚", 로제파스타: "🍝", 치킨카레: "🍛", 짜장면: "🍜", 봉골레: "🍝", 오리쌀국수: "🍜",
};

export function SharedWheel({ game, play, archived, menu }: {
  game: SharedWheelGame; play: (action: GameAction) => void; archived?: boolean; menu: () => void;
}) {
  const [items, change] = useState<string[]>([]);
  const ready = game.items.length === 6;
  const over = game.phase === "over";
  const spinning = !over && game.index !== undefined;
  const rotation = game.index == null ? 0 : 1800 - game.index * 60;
  const winner = over && game.index !== undefined ? game.items[game.index] : "";
  const shared = winner && game.items.filter(value => value.toLowerCase() === winner.toLowerCase()).length === 2;
  return <section className="game-panel food-game">
    <h2 role="status">{over ? winner + "!" : spinning ? "과연 오늘은?" : ready ? "둘이 고른 여섯 칸" :
      game.mineReady ? "상대를 기다리는 중" : "먹고 싶은 메뉴 3개"}</h2>
    {ready ? <>
      <div className="wheel many shared-disc" aria-label="두 사람의 메뉴 룰렛">
        <div className="wheel-clip">
          <div className={"menu-disc" + (spinning ? " rolling" : "")}
            style={{ transform: "rotate(" + rotation + "deg)" }}>
            {game.items.map((name, i) => <span key={i} title={name} className={over && i === game.index ? "chosen" : ""}
              style={{ transform: "rotate(" + i * 60 + "deg) translateY(-34cqw) rotate(" + (-i * 60 - rotation) + "deg)" }}>
                <b aria-hidden="true">{Object.hasOwn(dishes, name) ? dishes[name] : "🍽️"}</b>
                <em>{name}</em>
              </span>)}
          </div>
        </div>
        <div className="hub"><Cat variant="chef" /></div>
        <img className="pin" src="/lunch/pin.svg" alt="" draggable={false} />
      </div>
      <small>{over ? shared ? "둘 다 고른 메뉴예요!" : "오늘은 이걸로 먹자냥!" :
        spinning ? "같은 메뉴가 두 화면에 나와요" : "둘 다 고른 메뉴는 당첨 확률이 두 배!"}</small>
    </> : game.mineReady ? <>
      <Cat variant="chef" />
      <strong>{items.join(" · ")}</strong>
      <small>둘 다 확정하면 룰렛이 열려요.</small>
    </> : <>
      <small className="selection-note">{items.length ? items.join(" · ") :
        game.partnerReady ? "상대가 다 골랐어요!" : "각자 3개씩, 겹치는 메뉴는 두 칸이에요."}</small>
      <MenuPicker selected={items} change={change} limit={3} />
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
            {"메뉴 확정 " + items.length + "/3"}
          </button>}
      </>}
    </div>}
  </section>;
}
