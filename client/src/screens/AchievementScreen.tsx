import { closetImage } from "../ClosetArt";
import { useLayoutEffect, memo, useRef, useState } from "react";
import titles from "../../../server/titles.json";
import { goals, secrets, type Secret, type Goal } from "../achievements";
import type { useAlbum } from "../useAlbum";
import { useScreenBack } from "../useScreenBack";
import "./achievements.css";

export const Trophy = memo(function Trophy() {
  return <svg viewBox="0 0 48 48" aria-hidden="true" fill="#ffcf57" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round">
    <path d="M12 10H4Q3 24 17 24M36 10H44Q45 24 31 24M21 26h6v9l7 3v4H14v-4l7-3z"/>
    <path d="M10 6h28q0 23-14 23T10 6Z"/>
    <path d="m24 10 2 4.5 5 .5-4 3.5 1.5 5L24 21l-4.5 2.5 1.5-5-4-3.5 5-.5Z" fill="#fffef5" strokeWidth="1.6"/>
  </svg>;
});

const Emblem = memo(function Emblem({ id }: { id: Goal }) {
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
});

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

const tabs = ["기본", "도전", "히든", "칭호"] as const;
const ids = Object.keys(goals) as Goal[];
const formatCount = new Intl.NumberFormat("ko-KR");
type Album = ReturnType<typeof useAlbum>;
const total = ids.reduce((n, id) => n + goals[id].levels.length, 0);
function earnedCount(counts: Album["achievements"]["counts"]) {
  return ids.reduce((n, id) => n + goals[id].levels.filter(v => counts[id] >= v).length, 0);
}

export function AchievementButton({ album, open, disabled, chat = false }: {
  album: Album; open: () => void; disabled?: boolean; chat?: boolean;
}) {
  const { counts, equipped, challenges } = album.achievements;
  const earned = earnedCount(counts) + challenges.filter(c => c.earned).length
    + album.achievements.options.filter(item => item.id in secrets && item.earned).length;
  const max = total + Object.keys(secrets).length + challenges.length;
  return <button type="button" className={chat ? "chat-achievements" : "achieve-open"}
    disabled={disabled} onClick={open} aria-haspopup={chat ? "dialog" : undefined}>
    <Trophy />
    <span>{chat ? "내 업적" : "전체 업적"} <b className="achievement-count">{earned}/{max}</b></span>
    {!chat && <span className="achievement-meter" aria-hidden="true"><i style={{width: earned / max * 100 + "%"}} /></span>}
    {chat && equipped && <small>{titles[equipped]}</small>}
    {chat && <span aria-hidden="true">›</span>}
  </button>;
}

export function AchievementScreen({ album, home, chat = false, openCloset, backLabel }: {
  album: Album; home: () => void; chat?: boolean; backLabel?: string; openCloset?: () => void;
}) {
  useScreenBack(chat ? undefined : home);
  const { counts, error, track, options, equipped, equip, challenges } = album.achievements;
  const [tab, changeTab] = useState<typeof tabs[number]>("기본");
  const [target, setTarget] = useState<string>();
  const targetRow = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!target || !targetRow.current) return;
    const row = targetRow.current;
    row.scrollIntoView({ block: "center", behavior: "instant" });
    row.focus({ preventScroll: true });
    const timer = window.setTimeout(() => setTarget(undefined), 2400);
    return () => window.clearTimeout(timer);
  }, [target]);
  const [slide, setSlide] = useState<"forward" | "back">();
  function setTab(next: typeof tab) {
    if (next === tab) return;
    setTarget(undefined);
    setSlide(tabs.indexOf(next) > tabs.indexOf(tab) ? "forward" : "back");
    changeTab(next);
  }
  const touched = useRef(new Set<Goal>());
  const hidden = tab === "히든";
  const discoveries = options.filter(item => item.id in secrets);
  const items = tab === "기본" ? [] : [...(hidden ? discoveries : options)].sort((a, b) => Number(b.earned) - Number(a.earned));
  const earned = earnedCount(counts);
  const scores = {
    기본: [earned, total],
    도전: [challenges.filter(c => c.earned).length, challenges.length],
    히든: [discoveries.filter(item => item.earned).length, discoveries.length],
    칭호: [options.filter(item => item.earned).length, options.length],
  };
  const Page = chat ? "section" : "main";
  return <Page className="page achievements" data-slide={slide}>
    <header className="mast"><button onClick={home}>‹　{chat ? "채팅으로" : backLabel}</button>
      {chat ? <span>대화 시간은 계속 흘러요</span> : <button className="closet-open" onClick={openCloset}>
        <img data-locked={!album.sessionId} src={closetImage(album.sessionId ? "master" : "lock")} alt="" />
        냥이 옷장 {album.sessionId ? album.closet.earned.length + "/" + album.closet.rewards.length + " ›" : "· 로그인"}</button>}</header>
    <div className="achievement-heading"><h1>나의 업적</h1>
      <strong>★ 업적 {earned + scores.히든[0] + scores.도전[0]} / {total + discoveries.length + challenges.length}</strong>
    </div>
    <div className="honor-tabs" role="group" aria-label="업적 종류">
      {tabs.map(name => <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>
        {name} <b>{scores[name].join("/")}</b>
      </button>)}
    </div>
    {tab === "기본" ? <ul>{ids.map(id => {
      const { title, detail, levels, unit } = goals[id];
      const value = counts[id];
      const next = levels.find(n => value < n);
      return <li key={id} className={"goal-" + id}>
        <button type="button" className="goal-art" aria-label={title + " 아이콘 움직이기"}
          onClick={event => {
            animateGoal(event.currentTarget, id);
            touched.current.add(id);
            if (touched.current.size === ids.length) track("explore");
          }}>
          <Emblem id={id} />
        </button>
        <div className="goal-copy">
          <div><h2>{title}</h2><strong>{formatCount.format(value)}{unit}</strong></div>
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
    })}</ul> : tab === "도전" ? <section className="honor-panel" aria-label="도전과제">
      <p>기존 기록도 반영돼요. 달성한 칭호는 바로 장착해 보세요.</p>
      <div className="honor-list challenge-list">
        {challenges.map(({ id, detail, value, target, earned }, i) => (
          <article key={id} className={"challenge" + (earned ? " complete" : "")}>
            <header>
              <span aria-hidden="true">{earned ? "✓" : String(i + 1).padStart(2, "0")}</span>
              <h2>{titles[id]}</h2>
              {earned ? <button aria-pressed={equipped === id}
                aria-label={titles[id] + (equipped === id ? " 해제" : " 장착")}
                onClick={() => equip(equipped === id ? null : id)}>{equipped === id ? "해제" : "장착"}</button>
                : <b>{value} / {target}</b>}
            </header>
            {id === "variety" ? <div className="challenge-parts">
              {([["클릭", counts.clicks, 25], ["대화", counts.chats, 5],
                ["룰렛", counts.spins, 5], ["승리", counts.wins, 2]] as const).map(([name, n, limit]) =>
                <span key={name}>{name} {n >= limit ? "✓" : n + "/" + limit}</span>)}
            </div> : <p>{detail}</p>}
            <progress aria-label={titles[id] + " 진행도"} value={value} max={target} />
          </article>
        ))}
      </div>
    </section> : <section key={tab} className="honor-panel" aria-label={tab}>
      {hidden ? <p>힌트를 따라 발견하면 같은 이름의 칭호를 얻어요.</p> :
        <div className="title-preview">
          <strong>{album.username ? "@" + album.username : "게스트"}</strong>
          <span>{equipped ? "★ " + titles[equipped] : "칭호 미장착"}</span>
          <p>칭호를 바꾸면 채팅 상대에게 바로 보여요.</p>
          {equipped && <button onClick={() => equip(null)}>해제</button>}
        </div>}
      <div className="honor-list">
        {items.map(({ id, earned, detail }) => {
          const secret = id in secrets;
          const locked = secret && !earned;
          const active = equipped === id;
          return <div key={id} ref={target === id ? targetRow : undefined}
            tabIndex={target === id ? -1 : undefined} data-highlight={target === id}
            className={"honor-row" + (earned ? " unlocked" : "") + (active ? " equipped" : "")}>
            <span aria-hidden="true">{earned ? "★" : locked ? "?" : "☆"}</span>
            <div><h2>{locked ? "???" : titles[id]}</h2>
              <p>{locked ? secrets[id as Secret][0] : detail}</p>
            </div>
            {!earned ? <small>잠김</small> : hidden
              ? <button onClick={() => { setTab("칭호"); setTarget(id); }}>칭호 보기</button>
              : <button aria-pressed={active} aria-label={titles[id] + (active ? " 해제" : " 장착")}
                  onClick={() => equip(active ? null : id)}>{active ? "장착 중" : "장착"}</button>}
          </div>;
        })}
      </div>
    </section>}
    <small role="status">{error || album.error ? "업적 저장 상태를 확인해 주세요." :
      tab === "칭호" ? "장착한 칭호는 이 기기에 저장돼요." : album.username ? "업적은 내 계정에 저장돼요." : "로그인하면 업적도 계정에 저장돼요."}</small>
  </Page>;
}
