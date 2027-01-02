import { useState } from "react";
import rules from "../../../server/games/rules.json";
import "./ranking.css";

const KEY = "campfire.rankingName";
function savedName() {
  try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; }
}

// 로그인하지 않은 사람이 이름을 정해 랭킹에 등록한다. 회원은 아이디로 바로 오르므로 쓰지 않는다.
export function RankingForm({ busy, submit }: { busy: boolean; submit: (name: string) => void }) {
  const [name, setName] = useState(savedName);
  return <form className="ranking-form" onSubmit={event => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    try { localStorage.setItem(KEY, name.trim()); } catch { /* 다음에 다시 적으면 된다. */ }
    submit(name);
  }}>
    <input value={name} onChange={event => setName(event.target.value)} maxLength={rules.ranking.maxLength}
      aria-label="랭킹에 올릴 이름" placeholder="랭킹에 올릴 이름" autoComplete="off" enterKeyHint="done" />
    <button disabled={busy || !name.trim()}>{busy ? "잠시만요" : "등록"}</button>
    <small>등록해야 랭킹에 올라가고, 이름은 모두에게 보여요.</small>
  </form>;
}
