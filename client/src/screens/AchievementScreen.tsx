import { goals, type Goal } from "../achievements";
import type { useAlbum } from "../useAlbum";
import { useScreenBack } from "../useScreenBack";
import "./achievements.css";

export function Trophy() {
  return <svg viewBox="0 0 48 48" aria-hidden="true" fill="#ffcf57" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round">
    <path d="M12 10H4Q3 24 17 24M36 10H44Q45 24 31 24M21 26h6v9l7 3v4H14v-4l7-3z"/>
    <path d="M10 6h28q0 23-14 23T10 6Z"/>
    <path d="m24 10 2 4.5 5 .5-4 3.5 1.5 5L24 21l-4.5 2.5 1.5-5-4-3.5 5-.5Z" fill="#fffef5" strokeWidth="1.6"/>
  </svg>;
}

function Emblem({ id }: { id: Goal }) {
  if (id === "wins") return <Trophy />;
  return <svg viewBox="0 0 48 48" aria-hidden="true" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" fill="#fffef5">
    {id === "clicks" && <>
      <path d="M7 20 9 5l12 8q4-1 8 0L40 5l1 16c9 28-45 27-34-1Z"/>
      <path d="M14 11l5 4q-5 2-7 6Z" fill="#ffb259" stroke="none"/>
      <path d="M17 24v2m14-2v2m-11 5q2 3 4 0 2 3 4 0M4 28l6 1m-5 5 5-2m34-4-6 1m5 5-5-2" fill="none"/>
    </>}
    {id === "chats" && <>
      <path d="M31 16q14 0 14 12 0 6-5 9l1 6-9-4Q17 40 17 28Z" fill="#94c6ff"/>
      <path d="M20 6C0 6-1 25 9 29l-2 8 11-5C44 34 42 6 20 6Z"/>
      <path d="M13 19h.3m6.7 0h.3m6.7 0h.3" strokeWidth="4"/>
    </>}
    {id === "spins" && <>
      <g className="goal-wheel">
        <circle cx="24" cy="26" r="18"/>
        <path d="M24 26 9 16a18 18 0 0 1 30 0Z" fill="#ffaf6e"/>
        <path d="M24 26v18M9 36l30-20M9 16l30 20"/>
        <circle cx="24" cy="26" r="5" fill="#ffce55"/>
      </g>
      <path d="M18 3h12l-6 11Z" fill="#ff764e"/>
    </>}
  </svg>;
}

const motions = {
  clicks: ["none", "rotate(-14deg)", "rotate(11deg) scale(1.1)", "rotate(-5deg)", "none"],
  chats: ["none", "scale(.85)", "scale(1.16)", "scale(.96)", "none"],
  wins: ["none", "translateY(5%) scaleY(.9)", "translateY(-18%) rotate(-8deg)", "rotate(5deg)", "none"],
  spins: ["rotate(0deg)", "rotate(360deg)"],
};

function animateGoal(button: HTMLButtonElement, id: Goal) {
  const art = button.querySelector(id === "spins" ? ".goal-wheel" : "svg");
  if (!art) return;
  art.getAnimations().forEach(animation => animation.cancel());
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    art.animate({ opacity: [1, .6, 1] }, 180);
    return;
  }
  art.animate({ transform: motions[id] }, {
    duration: id === "spins" ? 650 : 480,
    easing: id === "spins" ? "ease-out" : "ease-in-out",
  });
}

const ids = Object.keys(goals) as Goal[];
export function AchievementScreen({ album, home }: { album: ReturnType<typeof useAlbum>; home: () => void }) {
  useScreenBack(home);
  const { counts, error } = album.achievements;
  const earned = ids.reduce((n, id) => n + goals[id].levels.filter(v => counts[id] >= v).length, 0);
  const total = ids.reduce((n, id) => n + goals[id].levels.length, 0);
  return <main className="page achievements">
    <header className="mast"><button onClick={home}>‹　홈으로</button><b>flow cat</b></header>
    <div className="achievement-heading"><h1>나의 업적</h1>
      <strong aria-label={`별 ${total}개 중 ${earned}개 획득`}>★　{earned} / {total}</strong>
    </div>
    <ul>{ids.map(id => {
      const { title, detail, levels, unit } = goals[id];
      const value = counts[id];
      const next = levels.find(n => value < n);
      return <li key={id} className={"goal-" + id}>
        <button type="button" className="goal-art" aria-label={title + " 아이콘 움직이기"}
          onClick={event => animateGoal(event.currentTarget, id)}>
          <Emblem id={id} />
        </button>
        <div className="goal-copy">
          <div><h2>{title}</h2><strong>{value.toLocaleString("ko-KR")}{unit}</strong></div>
          <p>{detail}</p>
        </div>
        <ol aria-label={title + " 단계"}>{levels.map((level, i) => {
          const prev = levels[i - 1] ?? 0;
          const done = value >= level;
          const pct = Math.max(0, Math.min(100, (value - prev) / (level - prev) * 100));
          return <li key={level} aria-label={level + unit + (done ? " 달성" : " 미달성")} className={done ? "earned" : ""}>
            <span><i style={{ width: pct + "%" }} /></span>{done ? "★" : "☆"} {level}{unit}
          </li>;
        })}</ol>
        {!next && <small>모두 달성!</small>}
      </li>;
    })}</ul>
    <small role="status">{error || album.error ? "업적 저장 상태를 확인해 주세요." :
      album.username ? "업적은 내 계정에 저장돼요." : "로그인하면 업적도 계정에 저장돼요."}</small>
  </main>;
}
