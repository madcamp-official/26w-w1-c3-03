import { useScreenBack } from "../useScreenBack";
import { Cat } from "../Cats";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { TrackAchievement } from "../achievements";
import { categories, colors, createSnackPicker, menuChoices, places, recordDraw, remainingChoices, type DrawHistory, type Category, type Choice, type LunchGroup } from "./lunchData";
import "./lunch.css";

function Art({ name }: { name: string }) {
  return <img draggable={false} className={"food-art " + name} src={"/lunch/" + name + ".svg"} alt="" />;
}

const stickers = {
  전체: ["burger", "pizza", "sushi", "noodles"],
  점심: ["toast", "bowl", "burger", "sushi"],
  저녁: ["stew", "taco", "pizza", "pasta"],
  술: ["beer", "wine", "highball", "soju"],
};

function FoodReaction({ item }: { item: Choice }) {
  const [replay, setReplay] = useState(0);
  const hot = ["stew", "noodles", "pasta"].includes(item.icon) && item.name !== "냉면";
  const effect = item.snacks ? "fizz" : hot ? "steam" : "twinkle";
  return <button type="button" className="dish" aria-label={(item.meal || item.name) + " 그림 움직이기"}
    onClick={() => setReplay(n => n + 1)}>
    <span key={replay} className={"dish-motion " + effect} aria-hidden="true">
      <Art name={item.icon} />
      {[0, 1, 2].map(i => <svg key={i} viewBox="0 0 24 30">
        {hot ? <path d="M12 28 C24 18 2 12 14 2" /> : item.snacks
          ? <circle cx="12" cy="15" r={i === 1 ? 8 : 6} />
          : <path d="M12 2 Q13 14 23 15 Q13 16 12 28 Q11 16 1 15 Q11 14 12 2Z" />}
      </svg>)}
    </span>
  </button>;
}

function shortName(item: Choice) {
  const first = item.name.split(" ")[0];
  if (first === "오니기리와") return "이규동";
  if (first === "나와민오리국수") return "나와민";
  return first.length > 5 ? item.meal : first;
}

function Wheel({ choices, category, choose, spinning, finish, startSpin, pick }: {
  choices: Choice[]; category: Category; choose: (category: Category) => void;
  spinning: boolean; finish: (index: number) => void; startSpin: () => void; pick: () => void;
}) {
  const [burst, setBurst] = useState(0);
  const rotor = useRef<HTMLDivElement>(null);
  const position = useRef(0);
  const [current, setCurrent] = useState(0);
  const [phase, setPhase] = useState<"running" | "slowing" | "picked">("running");
  const picked = phase === "picked";
  const generic = !choices[0].link;
  const count = choices.length;
  const angle = 360 / count;
  const drinking = generic && category === "술";
  const item = choices[current];

  useEffect(() => {
    if (!picked) return;
    const timer = window.setTimeout(() => finish(current), 700);
    return () => window.clearTimeout(timer);
  }, [picked, current, finish]);

  useLayoutEffect(() => {
    if (!spinning || phase === "picked") return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const slowing = phase === "slowing";
    const start = performance.now();
    const initial = slowing ? position.current : Math.floor(Math.random() * count);
    // 누른 순간의 후보에 한 바퀴 뒤 다시 도착하도록 같은 속도에서 감속한다.
    const target = Math.round(initial) + (reduced ? 0 : count);
    const stepMs = reduced ? 700 : 690 / count;
    const duration = reduced ? 0 : 2 * (target - initial) * stepMs;
    let frame: number;
    let previous = -1;
    function tick(time: number) {
      const elapsed = Math.max(0, time - start);
      const progress = duration ? Math.min(1, elapsed / duration) : 1;
      const steps = slowing
        ? target - (target - initial) * (1 - progress) ** 2
        : initial + elapsed / stepMs;
      const nearest = Math.round(steps);
      position.current = reduced ? nearest : steps;
      if (previous !== nearest) {
        previous = nearest;
        setCurrent(nearest % count);
      }
      if (rotor.current) rotor.current.style.transform =
        "rotate(" + (-angle * position.current) + "deg)";
      if (slowing && progress === 1) {
        setPhase("picked");
        return;
      }
      frame = requestAnimationFrame(tick);
    }
    tick(start);
    return () => cancelAnimationFrame(frame);
  }, [spinning, phase, count, angle]);

  return <>
    <section className="wheel-panel">
      <h1>{picked ? "골랐다냥!" : phase === "slowing" ? "과연 오늘은?" : spinning ? "돌아간다냥!" : "오늘 뭐 먹지?"}</h1>
      {!spinning ? <div className="menu-tabs" role="group" aria-label="룰렛 종류">
        {categories.map(c => <button key={c} aria-pressed={category === c} onClick={() => choose(c)}>{c}</button>)}
      </div> : <p>{picked ? (drinking ? "오늘의 술은…" : generic ? "오늘의 메뉴는…" : "오늘은 여기다냥!") : phase === "slowing" ? "마지막 한 바퀴!" : "마음이 가는 순간 멈춰요."}</p>}
      <div className={generic ? "wheel many" : "wheel"} role="group" aria-label={(generic ? category : "맛집") + " 룰렛"}
        onClick={() => setBurst(n => n + 1)}>
        <div className="wheel-stickers" aria-hidden="true" key={category + burst + phase}>
          {(generic ? stickers[category] : choices.slice(0, 4).map(c => c.icon)).map((icon, i) =>
            <Art key={i} name={icon} />)}
        </div>
        <div className="wheel-clip">
        <div className="rotor" ref={rotor}>
          {generic ? <div className="menu-disc" style={{
            background: "conic-gradient(from " + (-angle / 2) + "deg, " + choices.map((_, i) => {
              const end = (i + 1) * angle;
              return `${colors[i % colors.length]} 0 ${end - 0.4}deg, #625a47 0 ${end}deg`;
            }).join(",") + ")",
          }}>
            {choices.map((c, i) => <span key={c.name} className={picked && current === i ? "chosen" : ""}
              style={{ transform: "rotate(" + i * angle + "deg) translateY(-35cqw) rotate(" + (i * angle > 180 ? 90 : -90) + "deg)" }}>
              {c.name}
            </span>)}
          </div> : choices.map((c, i) => <div className={"slice" + (picked ? i === current ? " winner" : " dimmed" : "")} key={c.name}
            style={{ transform: "rotate(" + i * angle + "deg)", backgroundImage: "url(/lunch/slice" + i + ".svg)" }}>
            <Art name={c.icon} /><span>{shortName(c)}</span>
          </div>)}
        </div>
        </div>
        <div className={picked ? "hub celebrating" : "hub"}><Cat variant="chef" /></div>
        <Art name="pin" />
      </div>
      {!spinning ? <button className="more-lunch" onClick={pick}>학식 · 근처 맛집 룰렛　›</button>
        : generic ? <strong className="active-meal">{item.name}</strong>
        : <strong>{item.name}　·　{item.meal}</strong>}
    </section>
    {!spinning ? <button className="primary" onClick={startSpin}>{drinking ? count + "종 술로 돌리기" : generic ? count + "개 메뉴로 돌리기" : "룰렛 돌리기"}</button> : <button className="primary stop-wheel" onClick={() => setPhase("slowing")} disabled={phase !== "running"}>
      {picked ? "결과 공개!" : phase === "slowing" ? "멈추는 중…" : "여기서 멈추기!"}
    </button>}
  </>;
}

type View = "picker" | "list" | "spin" | "result";

export function LunchScreen({ home }: { home: () => void }) {
  const track = useContext(TrackAchievement);
  const [view, show] = useState<View>("list");
  const [group, select] = useState<LunchGroup | null>(null);
  const [category, setCategory] = useState<Category>("전체");
  const [history, setHistory] = useState<DrawHistory>({});
  const choices = group?.choices ?? remainingChoices(category, history);
  const exhausted = history[category]?.length === menuChoices(category).length;
  const [winner, setWinner] = useState<{ item: Choice; index: number } | null>(null);
  const [pickSnack] = useState(createSnackPicker);
  const [snack, setSnack] = useState("");
  const page = useRef<HTMLElement>(null);
  const item = winner?.item;
  const picker = view === "picker";
  const generic = !group;
  const result = view === "result";
  function back() {
    if (picker) {
      select(null);
      show("list");
    } else if (view !== "list") show("list");
    else if (group) show("picker");
    else home();
  }
  useScreenBack(back);
  const backLabel = picker ? "메뉴 룰렛" : view === "list" ? (generic ? "홈으로" : "다시 고르기") : generic ? "룰렛으로" : "후보 6곳";
  useLayoutEffect(() => {
    page.current?.scrollTo(0, 0);
    page.current?.focus({ preventScroll: true });
  }, [view]);

  function finish(i: number) {
    const selected = choices[i];
    if (view === "spin") track("spins", selected.name);
    setWinner({ item: selected, index: i });
    if (!group) setHistory(prev => recordDraw(prev, category, selected));
    setSnack(pickSnack(selected));
    show("result");
  }

  return <main ref={page} tabIndex={-1} className={"page lunch lunch-" + view + (generic ? " generic" : "")}
    style={{ background: result && winner ? colors[winner.index % colors.length] : undefined }}>
    <header className="mast">
      <button onClick={back}>‹　{backLabel}</button>
      {picker ? "맛집 룰렛" : group?.title ?? (view === "list" ? "메뉴 룰렛" : category + " 룰렛")}
    </header>

    {picker ? <>
      <section className="pick-heading"><div><h1>오늘은 어디서 먹을까?</h1>
        <p className="pen">가고 싶은 곳을 골라 봐!</p></div><Cat variant="chef" greeting="chef" /></section>
      <div className="pick-options">
        {places.map(g => <button key={g.title} onClick={() => { select(g); show("list"); }}>
          <span style={{ background: g.color }}><Art name={g.icon} /></span>
          <span>{g.prompt}<small>{g.description}</small></span><b aria-hidden="true">›</b>
        </button>)}
      </div>
      <small>교내 식단과 매장 운영 여부는 방문 전에 확인해 주세요.</small>
    </> : view === "list" && !generic ? <>
      <section className="places"><h1>{group.title}</h1><p>{group.description}</p>
        <div>{choices.map((c, i) => <button key={c.name} onClick={() => finish(i)}>
          <span style={{ background: colors[i] }}><Art name={c.icon} /></span>
          <span>{c.name}<small>{c.place}</small></span><em>{c.meal}</em>
        </button>)}</div>
      </section>
      <button className="primary" onClick={() => show("spin")}>이 6곳으로 돌리기</button>
      <small>식당을 누르면 추천 정보가 바로 열려요.</small>
    </> : result && item ? <>
      <section className={item.snacks ? "meal drink-result" : "meal"} role="status">
        <p className="pen">{generic ? (item.snacks ? "오늘의 술은" : "오늘의 메뉴는") : "오늘은 여기다냥!"}</p>
        <h1>{item.name}{generic && "!"}</h1>
        <div className="plate">
          <FoodReaction item={item} /><Cat variant="chef" />
          {generic && <><Art name="spark" /><Art name="shine" /></>}
        </div>
        {item.snacks && <div className="snack-row">
          <div><small>추천 안주</small><strong aria-live="polite">{snack}</strong></div>
          <button onClick={() => setSnack(pickSnack(item))}>다른 안주</button>
        </div>}
        {!generic && <><strong>{item.meal}</strong><p>{item.place}</p></>}
        <div className="meal-question"><span className="pen">이런 얘기는 어때?</span>{item.question}</div>
      </section>
      {item.link ? <a className="primary" href={item.link.url} target="_blank" rel="noopener noreferrer">
        {item.link.label}　↗</a> : <button className="primary" onClick={() => show("spin")}>{exhausted ? "처음부터 다시 돌리기" : "한 번 더 돌리기"}</button>}
      <footer>{!generic && <button className="outline" onClick={() => show("spin")}>다시 돌리기</button>}
        <button onClick={home}>{generic ? "이걸로 결정!　홈으로" : "‹　홈으로"}</button></footer>
    </> : <>
      <Wheel key={view} choices={choices} category={category} choose={setCategory} spinning={view === "spin"} finish={finish}
        startSpin={() => show("spin")} pick={() => show("picker")} />
      {generic ? <small>{exhausted ? "모두 뽑았어요. 이번에는 직전 당첨만 제외해요." : history[category]?.length ? "이미 나온 메뉴를 제외하고 " + choices.length + "개 남았어요." : "한 번 나온 메뉴는 모두 뽑을 때까지 제외돼요."}</small>
        : <small>빨간 화살표가 가리키는 식당을 뽑아요.</small>}
    </>}
  </main>;
}
