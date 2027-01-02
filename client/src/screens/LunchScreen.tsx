import { RouletteTabs } from "./RouletteTabs";
import { lunchArt } from "../preload";
import { useScreenBack } from "../useScreenBack";
import { go } from "../motion";
import { Cat } from "../Cats";
import { type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { TrackAchievement } from "../achievements";
import { categories, colors, createSnackPicker, mealCategory, drawPool, outingCategories, type OutingCategory, type DrawCategory, places, recordDraw, remainingChoices, type DrawHistory, type Category, type Choice, type LunchGroup } from "./lunchData";
import { MenuPicker, asMeal } from "./MenuPicker";
import { spinWheel } from "./wheelMotion";
import "./lunch.css";

function Art({ name }: { name: string }) {
  return <img draggable={false} className={"food-art " + name} src={lunchArt(name)} alt="" />;
}

const hotDishes = new Set([
  "stew", "noodles", "pasta", "pho", "duck-pho", "ramen", "kalguksu", "seolleongtang",
  "budae", "sundubu", "malatang", "tteokbokki", "sotbap", "rose-pasta", "vongole", "jjajang",
]);

function FoodReaction({ item }: { item: Choice }) {
  const [replay, setReplay] = useState(0);
  const hot = hotDishes.has(item.icon);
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

function Wheel({ choices, category, filters, spinning, finish, startSpin, pick }: {
  choices: Choice[]; category: DrawCategory; filters: ReactNode;
  spinning: boolean; finish: (index: number) => void; startSpin: () => void; pick: () => void;
}) {
  const [burst, setBurst] = useState(0);
  const rotor = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLElement>(null);
  const motion = useRef<ReturnType<typeof spinWheel> | null>(null);
  const onFinish = useRef(finish);
  useLayoutEffect(() => { onFinish.current = finish; }, [finish]);
  const [current, setCurrent] = useState(0);
  const [phase, setPhase] = useState<"running" | "slowing" | "picked">("running");
  const picked = phase === "picked";
  const outing = !!choices[0].outing;
  const generic = !choices[0].link;
  const count = choices.length;
  const angle = 360 / count;
  const drinking = generic && category === "술";

  useEffect(() => {
    if (!picked) return;
    const timer = window.setTimeout(() => onFinish.current(current), 700);
    return () => window.clearTimeout(timer);
  }, [picked, current]);

  useLayoutEffect(() => {
    if (!spinning || !rotor.current || !label.current) return;
    const output = label.current;
    const wheel = spinWheel(rotor.current, count, index => {
      const item = choices[index];
      output.textContent = generic ? item.name : item.name + "　·　" + item.meal;
    }, index => {
      setCurrent(index);
      setPhase("picked");
    });
    motion.current = wheel;
    return () => {
      wheel.dispose();
      motion.current = null;
    };
    // Choices stay fixed for a spin. Parent renders can recreate the array.
  }, [spinning, count, generic]);

  function stop() {
    if (phase !== "running") return;
    setPhase("slowing");
    motion.current?.stop();
  }

  return <>
    <section className="wheel-panel">
      {!spinning ? filters : <>
        <h1>{picked ? "골랐다냥!" : phase === "slowing" ? "과연 오늘은?" : "돌아간다냥!"}</h1>
        <p>{picked ? (outing ? "오늘의 놀거리는…" : drinking ? "오늘의 술은…" : generic ? "오늘의 메뉴는…" : "오늘은 여기다냥!") : phase === "slowing" ? "마지막 한 바퀴!" : "마음이 가는 순간 멈춰요."}</p>
      </>}
      <div className={generic ? "wheel many" : "wheel"} role="group" aria-label={(generic ? category : "맛집") + " 룰렛"}
        onClick={() => setBurst(n => n + 1)}>
        <div className="wheel-stickers" aria-hidden="true" key={category + burst + phase}>
          {choices.slice(0, 4).map(({ icon }, i) =>
            outing ? <span key={i}>{icon}</span> : <Art key={i} name={icon} />)}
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
              {Array.from(c.name).length > 6 ? Array.from(c.name).slice(0, 5).join("") + "…" : c.name}
            </span>)}
          </div> : choices.map((c, i) => <div className={"slice" + (picked ? i === current ? " winner" : " dimmed" : "")} key={c.name}
            style={{ transform: "rotate(" + i * angle + "deg)", backgroundImage: "url(/lunch/slice" + i + ".svg)" }}>
            <Art name={c.icon} /><span>{shortName(c)}</span>
          </div>)}
        </div>
        </div>
        <div className={picked ? "hub celebrating" : "hub"}>{outing ? <span className="outing-hub" aria-hidden="true">🎡</span> : <Cat variant="chef" />}</div>
        <Art name="pin" />
      </div>
      {!spinning ? outing ? <strong className="outing-caption">대전 놀거리 {count}개 중 하나를 뽑아요</strong> : <button className="more-lunch" onClick={pick}>학식 · 근처 맛집 룰렛　›</button>
        : <strong ref={label} className={generic ? "active-meal" : undefined} />}
    </section>
    {!spinning ? <button className="primary" onClick={startSpin}>{outing ? "놀거리 룰렛 돌리기" : drinking ? count + "종 술로 돌리기" : generic ? count + "개 메뉴로 돌리기" : "룰렛 돌리기"}</button> : <button className="primary stop-wheel" onClick={stop} disabled={phase !== "running"}>
      {picked ? "결과 공개!" : phase === "slowing" ? "멈추는 중…" : "여기서 멈추기!"}
    </button>}
  </>;
}

type View = "custom" | "picker" | "list" | "spin" | "result";

export function LunchScreen({ home, recruit }: { home: () => void; recruit: (name: string, place: string) => void }) {
  const track = useContext(TrackAchievement);
  const [view, show] = useState<View>("list");
  const [group, select] = useState<LunchGroup | null>(null);
  const [manual, setManual] = useState<Category | null>(null);
  const [automatic, setAutomatic] = useState(mealCategory);
  const [outing, setOuting] = useState(false);
  const [theme, setTheme] = useState<OutingCategory>("대전");
  const category = outing ? theme : manual ?? automatic;

  // 직접 고른 탭과 진행 중인 추첨은 시간대가 바뀌어도 유지한다.
  useEffect(() => {
    if (manual || group || view !== "list") return;
    const sync = () => setAutomatic(mealCategory());
    sync();
    const timer = window.setInterval(sync, 30_000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [manual, group, view]);
  const [history, setHistory] = useState<DrawHistory>({});
  const [custom, setCustom] = useState<string[]>([]);
  const editing = view === "custom";
  const [personal, setPersonal] = useState(false);
  const choices = personal ? custom.map(asMeal) : group?.choices ?? remainingChoices(category, history);
  const exhausted = !personal && history[category]?.length === drawPool(category).length;
  const [winner, setWinner] = useState<{ item: Choice; index: number } | null>(null);
  const [pickSnack] = useState(createSnackPicker);
  const [snack, setSnack] = useState("");
  const page = useRef<HTMLElement>(null);
  const item = winner?.item;
  const destination = item?.outing;
  const picker = view === "picker";
  const generic = !group;
  const result = view === "result";
  function back() {
    if (personal) go("back", () => { setPersonal(false); show("custom"); });
    else if (picker) go("back", () => {
      select(null);
      show("list");
    });
    else if (view === "spin" && generic) show("list"); // 같은 룰렛이 그대로 보이므로 밀지 않는다.
    else if (view !== "list") go("back", () => show("list"));
    else if (group) go("back", () => show("picker"));
    else home();
  }
  useScreenBack(back);
  const backLabel = personal ? "메뉴 편집" : picker ? "룰렛" : view === "list" ? (generic ? "홈으로" : "다시 고르기") : generic ? "룰렛으로" : "후보 6곳";
  useLayoutEffect(() => {
    page.current?.scrollTo(0, 0);
    page.current?.focus({ preventScroll: true });
  }, [view]);

  function finish(i: number) {
    const selected = choices[i];
    if (view === "spin") track("spins", selected.name);
    const nextSnack = pickSnack(selected);
    go("forward", () => {
      setWinner({ item: selected, index: i });
      if (!group && !personal) setHistory(prev => recordDraw(prev, category, selected));
      setSnack(nextSnack);
      show("result");
    });
  }

  return <main ref={page} tabIndex={-1} className={"page lunch lunch-" + view + (generic ? " generic" : "")}
    style={{ background: result && winner ? colors[winner.index % colors.length] : undefined }}>
    <header className="mast">
      <button onClick={back}>‹　{backLabel}</button>
      {editing || personal ? "맞춤 룰렛" : picker ? "맛집 룰렛" : group?.title ?? (view === "list" ? "룰렛" : outing ? "대전 놀거리 룰렛" : category + " 룰렛")}
    </header>

    {editing ? <>
      <section className="custom-meals">
        <h1>뭐 넣을까냥?</h1>
        <p>원하는 메뉴를 누르거나 직접 추가해요.</p>
        <MenuPicker selected={custom} change={setCustom} limit={36} />
      </section>
      <button className="primary" disabled={custom.length < 2} onClick={() => go("forward", () => { setPersonal(true); show("spin"); })}>
        {custom.length < 2 ? "2개 이상 골라 주세요" : custom.length + "개 메뉴로 돌리기"}
      </button>
      <small>선택한 메뉴를 다시 누르면 빠져요.</small>
    </> : picker ? <>
      <section className="pick-heading"><div><h1>오늘은 어디서 먹을까?</h1>
        <p className="pen">가고 싶은 곳을 골라 봐!</p></div><Cat variant="chef" greeting="chef" /></section>
      <div className="pick-options">
        {places.map(g => <button key={g.title} onClick={() => go("forward", () => { select(g); show("list"); })}>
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
      <button className="primary" onClick={() => go("forward", () => show("spin"))}>이 6곳으로 돌리기</button>
      <small>식당을 누르면 추천 정보가 바로 열려요.</small>
    </> : result && item && destination ? <>
      <section className="outing-result" role="status">
        <p className="pen">오늘은 여기다냥!</p>
        <h1>{item.name}</h1>
        <div aria-hidden="true">{item.icon}</div>
        <strong>{destination.search} · {destination.theme}</strong>
        <p>{item.question}</p>
        <a className="outing-map" href={"https://map.naver.com/p/search/" + encodeURIComponent(destination.search)}
          target="_blank" rel="noopener noreferrer">네이버 지도에서 보기 ↗</a>
      </section>
      <button className="primary" onClick={() => recruit(item.name, destination.search)}>같이 갈 사람 모집</button>
      <footer><button className="outline" onClick={() => go("back", () => show("spin"))}>다시 돌리기</button>
        <button onClick={back}>다른 놀거리 고르기</button></footer>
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
        {item.link.label}　↗</a> : <button className="primary" onClick={() => go("back", () => show("spin"))}>{exhausted ? "처음부터 다시 돌리기" : "한 번 더 돌리기"}</button>}
      <footer>{!generic && <button className="outline" onClick={() => go("back", () => show("spin"))}>다시 돌리기</button>}
        <button onClick={home}>{generic ? "이걸로 결정!　홈으로" : "‹　홈으로"}</button></footer>
    </> : <>
      <Wheel key={view} choices={choices} category={personal ? "전체" : category} spinning={view === "spin"} finish={finish}
        filters={<>
          <RouletteTabs outing={outing} select={setOuting} />
          <div className="menu-tabs" role="group" aria-label={outing ? "대전 놀거리 분류" : "메뉴 분류"}>
            {outing ? outingCategories.map(c =>
              <button key={c} aria-pressed={theme === c} onClick={() => setTheme(c)}>{c === "대전" ? "전체" : c}</button>) : <>
              {categories.map(c => <button key={c} aria-pressed={category === c} onClick={() => setManual(c)}>{c}</button>)}
              <button onClick={() => go("forward", () => show("custom"))}>맞춤</button>
            </>}
          </div>
        </>}
        startSpin={() => show("spin")} pick={() => go("forward", () => show("picker"))} />
      {personal ? <small>직접 고른 메뉴로 돌리고 있어요.</small> : generic ? <small>{exhausted ? "모두 뽑았어요. 이번에는 직전 당첨만 제외해요." : outing ? "같은 분류를 다 뽑을 때까지 중복 없이 추천해요." : history[category]?.length ? "이미 나온 메뉴를 제외하고 " + choices.length + "개 남았어요." : "한 번 나온 메뉴는 모두 뽑을 때까지 제외돼요."}</small>
        : <small>빨간 화살표가 가리키는 식당을 뽑아요.</small>}
    </>}
  </main>;
}
