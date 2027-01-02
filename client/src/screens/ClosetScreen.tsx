import { closetImage, PieceImage } from "../ClosetArt";
import { useLayoutEffect, useRef, useState } from "react";
import { pieces, slots, type Piece } from "../closet";
import type { useAlbum } from "../useAlbum";
import { useScreenBack } from "../useScreenBack";
import "./closet.css";

type Closet = ReturnType<typeof useAlbum>["closet"];
type View = "rewards" | "edit" | "unlock" | "saved";

function Art({ id }: { id: Piece }) {
  return <PieceImage key={id} className="piece" name={id} />;
}

export function Preview({ outfit, happy, locked }: { outfit: Piece[]; happy?: boolean; locked?: boolean }) {
  return <div className="closet-hero" role="img" aria-label={"까망이 · " + (outfit.map(id => pieces[id].name).join(", ") || "기본 모습")}>
    <svg className="closet-cat" viewBox="0 0 350 244" aria-hidden="true">
      <image href={closetImage("portrait")} width="350" height="244" />
      {happy ? <image href={closetImage("smile")} x="145" y="96" width="62" height="29" /> :
        <image href={closetImage("eyes")} width="350" height="244" />}
    </svg>
    {outfit.map(id => <div key={id} className={"worn slot-" + pieces[id].slot} data-piece={id}><Art id={id} /></div>)}
    {["spark", "spark2", "spark3", "spark4"].map(s => <img key={s} className={s} src={closetImage(s)} alt="" />)}
    {locked && <span>미리보기</span>}
  </div>;
}

export function ClosetScreen({ closet, back, header, records, editing, login, fromHome, onRewards, chat }: {
  chat?: { previewOnly: boolean; apply: (items: Piece[]) => void };
  closet: Closet; back: () => void; header?: (edit: () => void) => React.ReactNode;
  records?: () => void; editing: boolean; fromHome: boolean; onRewards?: () => void; login?: () => void;
}) {
  const { earned, outfit, rewards, fresh, markSeen } = closet;
  const [gifts] = useState(fresh);
  const gift = gifts[0];
  const [view, setView] = useState<View>(editing ? "edit" : gift ? "unlock" : "rewards");
  const [draft, setDraft] = useState(outfit);
  const [slot, setSlot] = useState(0);
  const [focus, setFocus] = useState<Piece | undefined>(() => outfit.find(id => pieces[id].slot === 0));
  const [failed, setFailed] = useState(false);
  const zoomDialog = useRef<HTMLDialogElement>(null);
  const exitDialog = useRef<HTMLDialogElement>(null);
  const goalDialog = useRef<HTMLDialogElement>(null);
  const dirty = draft.length !== outfit.length || draft.some(id => !outfit.includes(id));
  const selected = rewards.find(r => r.id === focus);
  const locked = selected && !selected.earned;
  const collected = rewards.filter(r => r.earned);
  const next = rewards.filter(r => !r.earned).sort((a,b) => b.value/b.target - a.value/a.target)[0];
  function show(page: View) {
    if (view === "unlock" && gift) markSeen(...gifts);
    setFailed(false);
    if (page === "rewards" && fromHome) onRewards?.();
    setView(page);
  }
  function tab(index: number) {
    setSlot(index);
    setFocus(draft.find(id => pieces[id].slot === index));
  }
  function choose(id: Piece) {
    setSlot(pieces[id].slot);
    setFocus(id);
    setFailed(false);
    if (!earned.includes(id) || (locked && draft.includes(id))) return;
    const others = draft.filter(item => pieces[item].slot !== pieces[id].slot);
    setDraft(draft.includes(id) && view === "edit" ? others : [...others, id]);
  }
  function edit(id?: Piece) {
    if (login) return login();
    if (id) choose(id);
    else tab(0);
    show("edit");
  }
  function leaveEditor() {
    setDraft(outfit);
    setFocus(undefined);
    if (fromHome) back();
    else show("rewards");
  }
  function changeOutfit(next: Piece[]) {
    setDraft(next);
    setFocus(next.find(id => pieces[id].slot === slot));
    setFailed(false);
  }
  function shuffle() {
    const next = slots.flatMap((_, index) => {
      const pool = earned.filter(id => pieces[id].slot === index);
      const choices = pool.length > 1 ? pool.filter(id => !draft.includes(id)) : pool;
      return choices.length ? [choices[Math.floor(Math.random() * choices.length)]] : [];
    });
    changeOutfit(next);
  }
  function goBack() {
    if (zoomDialog.current?.open) return zoomDialog.current.close();
    if (exitDialog.current?.open) return exitDialog.current.close();
    if (goalDialog.current?.open) return goalDialog.current.close();
    if (view === "rewards") return back();
    if (view === "edit" && locked) return tab(slot);
    if (view === "edit" && dirty) return exitDialog.current?.showModal();
    leaveEditor();
  }
  useScreenBack(goBack);
  const sheet = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => { sheet.current?.showModal(); }, []);
  function save(exit = false) {
    if (!closet.save(draft)) { setFailed(true); return; }
    exitDialog.current?.close();
    if (chat) {
      chat.apply(draft);
      back();
      return;
    }
    setFocus(undefined);
    if (exit) {
      if (fromHome) back();
      else show("rewards");
      return;
    }
    show("saved");
  }
  const preview = locked ? [...draft.filter(id => pieces[id].slot !== slot), selected.id] : draft;
  const done = view === "saved";
  const Page = chat ? "section" : "main";
  const content = <Page className={"closet " + view} key={view}>
    {view === "rewards" ? header?.(() => edit()) :
      <header className="mast"><button onClick={goBack}>‹　{view === "edit" && locked ? "옷장" : chat ? "채팅으로" : fromHome ? "홈으로" : "소품 보상"}</button>
        {chat ? <small>대화 시간은 계속 흘러요</small> : <b>냥이 옷장</b>}</header>}
    {view === "rewards" ? <>
      <div className="closet-overview">
      <div className="closet-line"><h1>내가 모은 소품</h1><b>{collected.length} / {rewards.length}</b></div>

      <progress max={rewards.length} value={collected.length} aria-label="모은 소품" />
      {next ? <button className="gift-card" onClick={() => edit(next.id)}>
        <Art id={next.id} /><span><small>다음 보상</small><b>{next.name}</b>
          {next.label} · {next.value} / {next.target}<br />{next.detail}</span>›</button>
        : <p className="gift-card">소품 {rewards.length}개를 모두 모았어요!</p>}
      </div>
      <div className="closet-inventory">
      <div className="closet-line"><h2>받은 보상</h2><button className="all-records" onClick={records}>전체 업적 · 칭호 ›</button></div>
      <div className="reward-list">
        {!collected.length && <p>아직 받은 소품이 없어요.<br />옷장에서 모든 소품을 미리 입혀 볼 수 있어요.</p>}
        {collected.map(r => <button key={r.id} onClick={() => { markSeen(r.id); edit(r.id); }}>
          <span><Art id={r.id} /></span><div><b>{r.name}{fresh.includes(r.id) && " · NEW"}</b>{r.label} · {r.detail}</div>›</button>)}
      </div>
      </div>
      <button className="primary" onClick={() => edit()}>{login ? "로그인하고 옷장 열기" : "냥이 옷장 열기"}</button>
    </> : view === "edit" ? <>
      <div className="closet-line"><h1>고양이 꾸미기</h1><span>보유　{collected.length} / {rewards.length}</span></div>
      <div className="closet-stage">
        <Preview outfit={preview} locked={locked} />
        <button className="closet-zoom" aria-label="착용 모습 확대" onClick={() => zoomDialog.current?.showModal()}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="10" cy="10" r="7" /><path d="M15 15L21 21M7 10H13M10 7V13" />
          </svg>
        </button>
      </div>
      <dialog ref={zoomDialog} className="closet-sheet zoom-sheet" aria-label="착용 모습 확대">
        <div className="zoom-frame"><Preview outfit={preview} locked={locked} /></div>
        <p>{locked && "미리보기 · "}{preview.map(id => pieces[id].name).join(" · ") || "기본 모습"}</p>
        <button className="primary" onClick={() => zoomDialog.current?.close()}>닫기</button>
      </dialog>
      <div className="closet-controls">
      <div className="outfit-tools">
        <button disabled={!earned.length} onClick={shuffle}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <rect x="2" y="2" width="16" height="16" rx="4" /><path d="M6 6h.3M14 14h.3M10 10h.3M6 14h.3M14 6h.3" />
          </svg>랜덤 코디
        </button>
        <button disabled={!preview.length} onClick={() => changeOutfit([])}>전체 벗기</button>
      </div>
      <div className="closet-tabs">{slots.map((name,i) => <button key={name} aria-pressed={i === slot} onClick={() => tab(i)}>{name}</button>)}</div>
      <div className="closet-tiles">{rewards.filter(r => r.slot === slot).map(r =>
        <button key={r.id} onClick={() => { choose(r.id); if (fresh.includes(r.id)) markSeen(r.id); }} aria-pressed={draft.includes(r.id)} data-preview={locked && focus === r.id}>
          <Art id={r.id} />{r.name}
          {!r.earned ? <img className="piece-status" src={closetImage("lock")} alt="잠김" /> :
            draft.includes(r.id) ? <svg className="piece-status checked" viewBox="0 0 18 18" role="img" aria-label={outfit.includes(r.id) ? "착용 중" : "선택 중"}>
              <circle cx="9" cy="9" r="9" fill="currentColor"/><path d="M5 9l3 3 5-6" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" />
            </svg> :
            fresh.includes(r.id) && <span className="piece-new" aria-label="새 소품" />}
        </button>)}</div>
      <div className="closet-info" role="status" data-locked={locked}>
        {selected ? <><div className="closet-line"><h2>{selected.name}</h2>
          <span>{locked ? "잠김" : draft.includes(selected.id) ? outfit.includes(selected.id) ? "착용 중" : "선택 중" : "벗음"}</span></div>
          <p>{selected.label} · {selected.detail}</p>
          {locked ? <div className="closet-line"><progress max={selected.target} value={selected.value} aria-label="업적 진행도" />
            {selected.value} / {selected.target}</div> : null}</>
          : <><h2>{slots[slot]} 장식 고르기</h2><p>다시 누르면 벗고, 잠긴 소품도 미리 볼 수 있어요.</p></>}
      </div>
      {failed && <p role="alert">저장하지 못했어요. 기기 저장 공간과 업적을 확인해 주세요.</p>}
      <div className="closet-actions">
        {locked && <button className="condition" onClick={() => goalDialog.current?.showModal()}>획득 조건 보기</button>}
        {chat?.previewOnly ? <p>홈에서 로그인하면 코디를 저장할 수 있어요.</p> :
          <button className="primary" disabled={locked && !dirty} onClick={() => save()}>
            {locked ? "보유 소품만 저장" : "이대로 저장하기"}
          </button>}
      </div>
      {locked && <dialog ref={goalDialog} aria-labelledby="piece-goal" className="closet-sheet">
        <Art id={selected.id} />
        <h2 id="piece-goal">{selected.name} 획득 조건</h2>
        <p>{selected.label} · {selected.detail}</p>
        <progress aria-label={selected.name + " 진행도"} max={selected.target} value={selected.value} />
        <p>{selected.value} / {selected.target} · 앞으로 {Math.max(0, selected.target - selected.value)}{pieces[selected.id].goal === "wins" ? "승" : "번"} 더!</p>
        <button className="primary" onClick={() => goalDialog.current?.close()}>옷장으로 돌아가기</button>
      </dialog>}
      <dialog ref={exitDialog} aria-labelledby="outfit-exit" className="closet-sheet">
        <h2 id="outfit-exit">꾸민 모습을 저장할까요?</h2>
        <p>저장하지 않으면 이전 모습으로 돌아가요.</p>
        {failed && <p role="alert">저장하지 못했어요. 다시 시도해 주세요.</p>}
        <button className="primary" onClick={() => save(true)}>저장하고 나가기</button>
        <button className="plain" onClick={leaveEditor}>저장하지 않고 나가기</button>
        <button className="plain" onClick={() => exitDialog.current?.close()}>계속 꾸미기</button>
      </dialog>
      </div>
    </> : <>
      <h1>{done ? "꾸미기 완료!" : "새 소품을 얻었어요!"}</h1>
      <p>{done ? "다음 대화부터 이 모습으로 만나요." : gifts.length > 1 ? `소품 ${gifts.length}개가 옷장에 추가됐어요.` : "새 소품을 바로 입혀 보세요."}</p>
      <Preview outfit={done ? outfit : [gift]} happy />
      <div className="closet-controls">
      {done ? <div className="outfit-summary"><b>착용한 소품</b>
        <div>{outfit.length ? outfit.map(id => <span key={id}><Art id={id} />{pieces[id].name}</span>) : "기본 모습"}</div></div>
        : <div className="gift-card"><Art id={gift} /><span><b>{pieces[gift].name}</b>{gifts.length > 1 ? `외 ${gifts.length - 1}개 · 소품 보상에서 확인해요` : "옷장에 추가됐어요."}</span></div>}
      <button className="later" onClick={() => done ? edit() : show("rewards")}>{done ? "다시 꾸미기" : "나중에 입을게요"}</button>
      <button className="primary" onClick={() => done ? show("rewards") : edit(gift)}>{done ? "소품 보상 보기" : "바로 입어 보기"}</button>
      </div>
    </>}
  </Page>;
  return chat ? <dialog ref={sheet} className="chat-closet-dialog" aria-label="냥이 옷장"
    onCancel={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      goBack();
    }}>{content}</dialog> : content;
}
