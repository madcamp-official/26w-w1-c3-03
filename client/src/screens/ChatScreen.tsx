import { useScreenBack } from "../useScreenBack";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { MAX_MESSAGE_LENGTH, type ChatScreenProps } from "../types";
import { Masthead } from "./StartScreen";
import { GamePanel, gameLabel } from "./GamePanel";
import { Cat, CatPair, ReceiverArt } from "../Cats";

import catalog from "../../../server/catalog.json";
import type { useChat } from "../useChat";

const { greetings, topics } = catalog;
const timeFormat = new Intl.DateTimeFormat("ko-KR", { hour: "numeric", minute: "2-digit" });
const CHAT_SECONDS = catalog.chatSeconds;

function ChatHeader({ timer, partnerNickname, onExit, gaming }: {
  timer: ReturnType<typeof useChat>["clock"]; partnerNickname: string; onExit: () => void; gaming: boolean;
}) {
  const [seconds, setSeconds] = useState(CHAT_SECONDS);
  const paused = !timer.runningSince;

  useLayoutEffect(() => {
    if (paused) {
      setSeconds(Math.ceil(timer.remainingMs / 1000));
      return;
    }
    const end = timer.runningSince + timer.remainingMs;
    let timeout: number;
    // 탭이 숨겨져 타이머가 늦게 실행돼도 실제 경과 시간으로 보정한다.
    function update() {
      window.clearTimeout(timeout);
      const remaining = Math.max(0, end - Date.now());
      const next = Math.ceil(remaining / 1000);
      setSeconds(next);
      if (next > 0) {
        timeout = window.setTimeout(update, remaining - (next - 1) * 1000);
      }
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", update);
    };
  }, [timer, paused]);

  const clock = [Math.floor(seconds / 60), seconds % 60]
    .map(value => String(value).padStart(2, "0")).join(":");
  const phase = paused ? "paused" : seconds === 0 ? "elapsed" : seconds <= 10 ? "urgent" : seconds <= 30 ? "soon" : "normal";
  const showThirty = seconds <= 30 && seconds > 27;
  const showTen = seconds <= 10 && seconds > 7;
  const alert = !paused && (showThirty || showTen);
  const label = paused ? "일시정지" : seconds === 0 ? "대화 종료" : showThirty ? "30초 남았냥!" : showTen ? "10초 남았냥!" : "남은 시간";
  return <header className="top">
    <Cat avatar alert={alert} />
    <div className="partner-info">
      <h1 className={partnerNickname.length > 6 ? "long-name" : undefined}>{partnerNickname}</h1>
      <span><img src="/cats/dot.svg" alt="" />연결됨</span>
    </div>
    <div className="chat-timer" data-phase={phase}>
      <small role="status">{label}</small>
      <strong role="timer" aria-label="남은 시간">{clock}</strong>
    </div>
    <button className="exit" onClick={onExit}>{gaming ? "채팅방" : "나가기"}</button>
  </header>;
}

export function ChatScreen({ chat, onLeave }: { chat: ReturnType<typeof useChat>; onLeave: ChatScreenProps["onLeave"] }) {
  const { messages, myNickname, partnerNickname, typing, changeTopic, send: onSend } = chat;
  const lastSignal = useRef(0);
  function draft(value: string) {
    setText(value);
    if (!value.trim() || Date.now() - lastSignal.current > 800) {
      lastSignal.current = value.trim() ? Date.now() : 0;
      chat.signalTyping(Boolean(lastSignal.current));
    }
  }
  const [intro, setIntro] = useState(true);
  const [gaming, setGaming] = useState(false);
  const gameNotice = !gaming && chat.game.phase !== "idle";
  const [introTaps, setIntroTaps] = useState(0);
  const [text, setText] = useState("");
  const [direct, setDirect] = useState(false);
  const [unread, setUnread] = useState(false);
  const follow = useRef(true);
  const topic = chat.topics.at(-1)!;
  const input = useRef<HTMLTextAreaElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useScreenBack(() => {
    if (gaming) setGaming(false);
    else if (dialog.current?.open) dialog.current.close();
    else if (dialog.current) dialog.current.showModal();
    else setIntro(false);
  });
  const log = useRef<HTMLDivElement>(null);
  const question = topics[topic.round]?.[topic.choice];
  const answers = messages.slice(topic.start).filter(m => !greetings.includes(m.text));
  const mine = answers.some(m => m.sender === "me");
  const theirs = answers.some(m => m.sender === "partner");
  const ready = Boolean(question) && mine && theirs;
  const swapped = (index: number) => {
    const current = chat.topics[index];
    const previous = chat.topics[index - 1];
    return current.revision > (previous?.revision ?? 0) + (current.round > (previous?.round ?? 0) ? 1 : 0);
  };
  const records = new Map<number, string>();
  chat.topics.forEach((item, index) => {
    const title = topics[item.round]?.[item.choice];
    if (!title || (item === topic && !ready)) return;
    const end = chat.topics[index + 1]?.start ?? messages.length;
    for (let i = item.start; i < end; i++) {
      if (!greetings.includes(messages[i].text)) {
        records.set(i, (swapped(index) ? "질문 변경 · " : "") + title);
        break;
      }
    }
  });
  const first = !messages.length;
  const last = messages.at(-1);

  const chatPage = useRef<HTMLElement>(null);
  const pairOrigin = useRef<DOMRect | null>(null);
  const enterChat = useCallback(() => {
    // 대기 → 매칭 애니메이션 중에 눌러도 현재 보이는 크기부터 이어 간다.
    pairOrigin.current = document.querySelector(".matched .match .cat-art")?.getBoundingClientRect() ?? null;
    setIntro(false);
  }, []);

  useLayoutEffect(() => {
    const page = chatPage.current;
    const from = pairOrigin.current;
    pairOrigin.current = null;
    if (!page || !from?.width || !first || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const pair = page.querySelector(".hello");
    const to = pair?.getBoundingClientRect();
    if (!pair || !to?.width) return;

    const ease = "cubic-bezier(.22,.72,.22,1)";
    const move = pair.animate([
      { transformOrigin: "top left", transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})` },
      { transformOrigin: "top left", transform: "none" },
    ], { duration: 560, easing: ease });
    const background = page.animate(
      [{ backgroundColor: "var(--green)" }, { backgroundColor: "var(--paper)" }],
      { duration: 420, easing: ease }
    );
    const details = Array.from(page.querySelectorAll(".top, .topic, .greetings > :not(.hello), form"),
      node => node.animate([
        { opacity: 0, transform: "translateY(6px)" },
        { opacity: 1, transform: "none" },
      ], { duration: 260, delay: node.matches(".top, .topic") ? 0 : 180, easing: ease, fill: "backwards" }));
    return () => {
      move.cancel();
      background.cancel();
      details.forEach(animation => animation.cancel());
    };
  }, [intro, first]);

  useEffect(() => {
    if (!intro || !first) return;
    const timer = window.setTimeout(enterChat, 2000);
    return () => window.clearTimeout(timer);
  }, [intro, introTaps, first, enterChat]);

  function jumpToLatest() {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
    follow.current = true;
    setUnread(false);
  }

  useLayoutEffect(() => {
    if (!last) return;
    if (follow.current || last.sender === "me") jumpToLatest();
    else setUnread(true);
  }, [last]);

  useLayoutEffect(() => {
    const el = log.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (follow.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [first, gaming]);

  useLayoutEffect(() => {
    const field = input.current;
    if (!field || CSS.supports("field-sizing", "content")) return;
    // Browsers without intrinsic textarea sizing still need to shrink after sending.
    const fit = () => {
      field.style.height = "auto";
      field.style.height = field.scrollHeight + "px";
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [text, intro, first]);

  // Keep the last bubble above a growing draft before the next paint.
  useLayoutEffect(() => {
    const el = log.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [text, typing, ready, topic]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    setDirect(false);
    lastSignal.current = 0;
    onSend(text);
    setText("");
    input.current?.focus({ preventScroll: true });
  }

  if (intro && !messages.length) return <main className="page matched">
    <Masthead />
    <section><h1>실이 이어졌어요!</h1><p>{partnerNickname}님과 단둘이 이야기할 수 있어요.</p></section>
    <div><CatPair className="match" onPlay={() => setIntroTaps(n => n + 1)} />
      <div className="names"><span>{myNickname}<small>나</small></span><span>{partnerNickname}</span></div>
    </div>
    <button className="primary" onClick={enterChat}>대화 시작하기</button>
    <small>잠시 후 자동으로 채팅방으로 이동해요.</small>
  </main>;

  return <main className={gaming ? "chat gaming" : "chat"} ref={chatPage}>
    <ChatHeader timer={chat.clock} partnerNickname={partnerNickname} gaming={gaming}
      onExit={() => gaming ? setGaming(false) : dialog.current?.showModal()} />
    {gaming && <GamePanel key={chat.game.revision} chat={chat} close={() => setGaming(false)} />}
    {gameNotice && <button className="game-notice" onClick={() => setGaming(true)}>
      <span aria-live="polite">{gameLabel(chat.game)}</span><span>열기　›</span>
    </button>}

    {!gaming && question && !ready && <section className="topic" aria-live="polite">
      <img src="/cats/paw.svg" alt="" />
      <div key={topic.revision}>
        {swapped(chat.topics.length - 1) && <small className="swap-note">질문이 바뀌었어요</small>}
        <strong>{question}</strong>
        <div className="hint"><span aria-label={topic.round + 1 + " / " + topics.length}>
          {topics.map((_, i) => <i key={i} className={i <= topic.round ? "on" : ""} />)}
          <b>{topic.round + 1}/{topics.length}</b>
        </span>{mine ? "상대의 답을 기다려요" : theirs ? "이제 내 차례예요" : "둘 다 답하면 다음 질문이 열려요"}</div>
      </div>
      <button disabled={mine || theirs} aria-label={mine || theirs ? "답변이 있어 교체할 수 없어요" : "교체"}
        onClick={() => changeTopic(false)}>{mine || theirs ? "답변 중" : "교체"}</button>
    </section>}

    {first && !gaming ? <section className={"greetings" + (direct ? " direct" : "")}>
      <CatPair className="hello" />
      {text ? <h2 className="pen">첫마디를 적고 있어요</h2> : direct ? <>
        <h2 className="pen">먼저 답해 볼까요?</h2>
        <button className="plain" onClick={() => setDirect(false)}>추천 인사 다시 보기</button>
      </> : <>
      <h2 className="pen">첫마디가 어렵다면</h2>
      <p>인사를 고르거나 바로 질문에 답해 보세요.</p>
      {greetings.map(s => <button key={s} onClick={() => { draft(s); input.current?.focus(); }}>{s}</button>)}
      <button className="plain" onClick={() => { setDirect(true); input.current?.focus(); }}>질문에 바로 답하기</button>
      </>}
    </section> : <div className="log" ref={log} role="log" aria-label="대화 내역"
      onScroll={({ currentTarget: el }) => {
        follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 32;
        if (follow.current) setUnread(false);
      }}>
      {!gaming ? <div className="connected"><CatPair className="mini" />
        <span>{partnerNickname}님과 연결됐어요</span>
      </div> : first && !typing && <small>게임 중에도 메시지를 주고받을 수 있어요.</small>}
      {messages.map((message, i) => {
        const label = records.get(i);
        return <Fragment key={i}>
          {!gaming && label && <p className="record">{label}</p>}
          <div className={"line " + message.sender + "-line"}>
          <p className={"bubble " + message.sender} aria-label={(message.sender === "me" ? myNickname : partnerNickname) + ": " + message.text}>{message.text}</p>
          <time>{timeFormat.format(message.sentAt)}</time>
          </div>
        </Fragment>;
      })}
      {typing && <div className="replying" role="status">
        <span className="avatar"><ReceiverArt /></span>
        <span className="reply-dots" aria-hidden="true"><i /><i /><i /></span>
        <span>{partnerNickname}님이 입력 중이에요</span>
      </div>}
    </div>}
    {!gaming && first && typing && <small className="initial-typing" role="status">{partnerNickname}님이 입력 중이에요</small>}
    {unread ? <button className="next" onClick={jumpToLatest}>새 메시지 ↓</button> : !gaming && question && ready && <button className="next" onClick={() => changeTopic(true)}>
      {topic.round === topics.length - 1 ? "자유롭게 대화하기" : "다음 질문 보기　→"}
    </button>}
    <form onSubmit={submit}>
      {!gaming && !gameNotice && <button type="button" className="game-open" onClick={() => setGaming(true)}>게임</button>}
      <textarea ref={input} rows={1} enterKeyHint="send" aria-label="메시지" placeholder={first && direct ? "답을 적어 주세요" : "메시지를 적어 주세요"} value={text}
        onChange={e => draft(e.target.value)} maxLength={MAX_MESSAGE_LENGTH} autoComplete="off"
        onKeyDown={e => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
          e.preventDefault();
          if (!e.repeat) e.currentTarget.form?.requestSubmit();
        }} />
      <button onMouseDown={e => e.preventDefault()} disabled={!text.trim()}>전송</button>
    </form>
    <dialog ref={dialog} aria-labelledby="leave-title">
      <h2 id="leave-title">대화를 끝낼까요?</h2>
      <p>대화는 서버에 저장돼요.<br />이 방에는 다시 들어올 수 없어요.</p>
      <button className="primary" onClick={() => dialog.current?.close()}>계속 대화하기</button>
      <button className="plain" onClick={onLeave}>나가기</button>
    </dialog>
  </main>;
}
