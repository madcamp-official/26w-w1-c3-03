import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { colors, groups, type Choice, type LunchGroup } from "./lunchData";
import "./lunch.css";

function Art({ name }: { name: string }) {
  return <img className={"food-art " + name} src={"/lunch/" + name + ".svg"} alt="" />;
}

function shortName(item: Choice) {
  const first = item.name.split(" ")[0];
  if (first === "오니기리와") return "이규동";
  if (first === "나와민오리국수") return "나와민";
  return first.length > 5 ? item.meal : first;
}

function Wheel({ group, spinning, finish, startSpin, pick }: {
  group: LunchGroup; spinning: boolean; finish: (index: number) => void; startSpin: () => void; pick: () => void;
}) {
  const rotor = useRef<HTMLDivElement>(null);
  const step = useRef(0);
  const [current, setCurrent] = useState(0);
  const [stopping, setStopping] = useState(false);
  const generic = !group.choices[0].link;
  const item = group.choices[current];

  useEffect(() => {
    if (stopping) {
      const timer = window.setTimeout(() => finish(current), 240);
      return () => window.clearTimeout(timer);
    }
  }, [stopping, current, finish]);

  useLayoutEffect(() => {
    if (!spinning || stopping) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    const initial = Math.floor(Math.random() * 6);
    let frame: number;
    step.current = -1;
    function tick(time: number) {
      // 회전과 결과를 같은 각도에서 계산해 화살표와 결과를 일치시킨다.
      const steps = initial + (time - start) / (reduced ? 700 : 115);
      const nearest = Math.round(steps);
      if (step.current !== nearest) {
        step.current = nearest;
        setCurrent(nearest % 6);
      }
      if (rotor.current) rotor.current.style.transform =
        "rotate(" + (-60 * (reduced ? nearest : steps)) + "deg)";
      frame = requestAnimationFrame(tick);
    }
    tick(start);
    return () => cancelAnimationFrame(frame);
  }, [spinning, stopping]);

  function stop() {
    if (!rotor.current || stopping) return;
    const nearest = step.current;
    rotor.current.style.transform = "rotate(" + (-60 * nearest) + "deg)";
    setStopping(true);
  }

  return <>
    <section className="wheel-panel">
      <h1>{spinning ? "돌아간다냥!" : "오늘 점심 뭐 먹지?"}</h1>
      <p className={spinning ? "" : "pen"}>{spinning
        ? generic ? "지금이다 싶을 때 멈춰요." : "먹고 싶은 곳이 보이면 멈춰요."
        : "셰프 냥이에게 맡겨 봐!"}</p>
      <div className="wheel" aria-label="점심 룰렛">
        <div className="wheel-clip">
        <div className={"rotor" + (stopping ? " stopping" : "")} ref={rotor}>
          {group.choices.map((c, i) => <div className="slice" key={c.name}
            style={{ transform: "rotate(" + i * 60 + "deg)", backgroundImage: "url(/lunch/slice" + i + ".svg)" }}>
            <Art name={c.icon} /><span>{shortName(c)}</span>
          </div>)}
        </div>
        </div>
        <div className="hub"><Art name="chef" /></div>
        <Art name="pin" />
      </div>
      {!spinning ? <button className="more-lunch" onClick={pick}>학식 · 근처 맛집도 보기　›</button>
        : generic ? <div className="wheel-dots" aria-hidden="true">{colors.map((c, i) =>
        <i key={c} className={i === current ? "active" : ""} />)}</div>
        : <strong>{item.name}　·　{item.meal}</strong>}
    </section>
    {!spinning ? <button className="primary" onClick={startSpin}>룰렛 돌리기</button> : <button className="primary stop-wheel" onClick={stop} disabled={stopping}>
      {stopping ? "골랐다냥!" : "여기서 멈추기!"}
    </button>}
  </>;
}

type View = "picker" | "list" | "spin" | "result";

export function LunchScreen({ home }: { home: () => void }) {
  const [view, show] = useState<View>("picker");
  const [group, select] = useState(groups[0]);
  const [index, setIndex] = useState(0);
  const page = useRef<HTMLElement>(null);
  const item = group.choices[index];
  const picker = view === "picker";
  const generic = !group.choices[0].link;
  const result = view === "result";
  const backHome = picker || generic;
  useLayoutEffect(() => {
    page.current?.scrollTo(0, 0);
    page.current?.focus({ preventScroll: true });
  }, [view]);

  function finish(i: number) {
    setIndex(i);
    show("result");
  }

  return <main ref={page} tabIndex={-1} className={"page lunch lunch-" + view + (generic ? " generic" : "")}
    style={{ background: result ? colors[index] : undefined }}>
    <header className="mast">
      <button onClick={backHome ? home : () => show("picker")}>‹　{backHome ? "홈으로" : "다시 고르기"}</button>
      {backHome ? "점심 룰렛" : group.title}
    </header>

    {picker ? <>
      <section className="pick-heading"><div><h1>오늘은 어디서 먹을까?</h1>
        <p className="pen">끌리는 질문 하나만 골라 봐!</p></div><Art name="chef" /></section>
      <div className="pick-options">
        {groups.map(g => <button key={g.title} onClick={() => { select(g); show("list"); }}>
          <span style={{ background: g.color }}><Art name={g.icon} /></span>
          <span>{g.prompt}<small>{g.description}</small></span><b aria-hidden="true">›</b>
        </button>)}
      </div>
      <small>교내 식단과 매장 운영 여부는 방문 전에 확인해 주세요.</small>
    </> : view === "list" && !generic ? <>
      <section className="places"><h1>{group.title}</h1><p>{group.description}</p>
        <div>{group.choices.map((c, i) => <button key={c.name} onClick={() => finish(i)}>
          <span style={{ background: colors[i] }}><Art name={c.icon} /></span>
          <span>{c.name}<small>{c.place}</small></span><em>{c.meal}</em>
        </button>)}</div>
      </section>
      <button className="primary" onClick={() => show("spin")}>이 6곳으로 돌리기</button>
      <small>식당을 누르면 추천 정보가 바로 열려요.</small>
    </> : result ? <>
      <section className="meal" role="status">
        <p className="pen">{generic ? "오늘의 점심은" : "오늘 점심은 여기다냥!"}</p>
        <h1>{item.name}{generic && "!"}</h1>
        <div className="plate">
          <Art name={item.icon} /><Art name="chef" />
          {generic && <><Art name="spark" /><Art name="shine" /></>}
        </div>
        {!generic && <><strong>{item.meal}</strong><p>{item.place}</p></>}
        <div className="meal-question"><span className="pen">밥 먹으면서 물어봐!</span>{item.question}</div>
      </section>
      {item.link ? <a className="primary" href={item.link.url} target="_blank" rel="noopener noreferrer">
        {item.link.label}　↗</a> : <button className="primary" onClick={() => show("spin")}>한 번 더 돌리기</button>}
      <footer>{!generic && <button className="outline" onClick={() => show("spin")}>다시 돌리기</button>}
        <button onClick={home}>{generic ? "이걸로 결정!　홈으로" : "‹　홈으로"}</button></footer>
    </> : <>
      <Wheel key={view} group={group} spinning={view === "spin"} finish={finish}
        startSpin={() => show("spin")} pick={() => show("picker")} />
      {generic ? <small>{view === "list" ? "멈추기 버튼을 누르면 오늘의 메뉴가 정해져요." : "빨간 화살표가 가리키는 메뉴를 뽑아요."}</small>
        : <button className="plain" onClick={() => show("list")}>후보 6곳 다시 보기</button>}
    </>}
  </main>;
}
