import { useState } from "react";
import { menuChoices, outings, type Choice } from "./lunchData";
import "./menuPicker.css";

const meals = menuChoices("전체");
export function asMeal(name: string): Choice {
  return meals.find(item => item.name === name) ??
    { name, icon: "cloche", meal: "", place: "", question: "이 메뉴는 어디서 먹을 때 제일 맛있어요?" };
}

export function MenuPicker({ selected, change, limit, outing = false }: {
  selected: string[]; change: (next: string[]) => void; limit: number; outing?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const name = draft.normalize("NFC").trim().replace(/\s+/g, " ");
  const full = selected.length >= limit;
  const duplicate = selected.some(item => item.toLowerCase() === name.toLowerCase());
  const invalid = /[\p{Cc}\p{Cf}]/u.test(draft) || name.length > 12;
  function add() {
    if (!name || duplicate || full || invalid) return;
    change([...selected, name]);
    setDraft("");
  }
  function toggle(item: string) {
    if (selected.includes(item)) change(selected.filter(value => value !== item));
    else if (!full) change([...selected, item]);
  }
  const base = (outing ? outings : meals).map(m => m.name);
  const options = [...selected.filter(item => !base.includes(item)), ...base];
  return <div className="menu-picker">
    <div className="menu-entry">
      <input aria-label="직접 후보 입력" autoComplete="off" maxLength={12} disabled={full}
        placeholder={full ? "후보를 눌러 제외해요" : "직접 입력 · 최대 12자"} value={draft}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); add(); }
        }} />
      <button disabled={!name || full || duplicate || invalid} onClick={add}>추가</button>
    </div>
    <div className="menu-count"><span role="status">{invalid ? "사용할 수 없는 문자예요" : duplicate ? "이미 선택한 후보예요" :
      "선택 " + selected.length + " / " + limit}</span>
      {limit >= base.length && <button onClick={() => change(options.slice(0, limit))} disabled={full}>전체 선택</button>}
      <button onClick={() => change([])} disabled={!selected.length}>전체 해제</button>
    </div>
    <div className="menu-grid" role="group" aria-label={outing ? "대전 놀거리 후보" : "메뉴 후보"}>
      {options.map(item => <button key={item} aria-label={item} aria-pressed={selected.includes(item)}
        disabled={full && !selected.includes(item)} onClick={() => toggle(item)}>{item}</button>)}
    </div>
  </div>;
}
