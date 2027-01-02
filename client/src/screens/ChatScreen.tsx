import { turnLimit } from "./Countdown";
import { useSecondsLeft } from "./useSecondsLeft";
import { useScreenBack } from "../useScreenBack";
import { cancelSheet, closeSheet, fadeIn, go } from "../motion";
import { Fragment, memo, useMemo, type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { MAX_MESSAGE_LENGTH, type Game, type ChatScreenProps } from "../types";
import { ClosetScreen } from "./ClosetScreen";
import { closetImage } from "../ClosetArt";
import type { useAlbum } from "../useAlbum";
import { Masthead } from "./StartScreen";
import { GameSticker } from "./GameSticker";
import { GamePanel, gameLabel, names, score, InviteTime, RoundSummary } from "./GamePanel";
import { Cat, CatPair } from "../Cats";

import catalog from "../../../server/catalog.json";
import type { useChat } from "../useChat";

const { greetings, topics, reactions: reactionList } = catalog;
const REACTION_COOLDOWN = 1000;
const isEmoji = (text: string) => !/[ㄱ-ㅎ가-힣]/.test(text);
const timeFormat = new Intl.DateTimeFormat("ko-KR", { hour: "numeric", minute: "2-digit" });
const CHAT_SECONDS = catalog.chatSeconds;

function ChatHeader({ timer, game, partnerNickname, partnerTitle, onExit, gaming }: {
  game: ReturnType<typeof useChat>["game"];
  timer: ReturnType<typeof useChat>["clock"]; partnerNickname: string; partnerTitle?: string; onExit: () => void; gaming: boolean;
}) {
  const timed = game.phase === "play" && "turnRemainingMs" in game ? game : undefined;
  const board = timed && "board" in timed ? timed : undefined;
  const turnOf = timed && "turn" in timed ? timed : undefined; // 상대 맞추기는 퀴즈 중에만 차례가 있다.
  const turnEnd = timed?.turnEndsAt;
  const paused = !timer.runningSince && !turnEnd;

  const remaining = useSecondsLeft(paused ? undefined : turnEnd ?? timer.runningSince + timer.remainingMs, timer.remainingMs);
  const limit = timed && turnEnd ? turnLimit(timed) : CHAT_SECONDS;
  // 첫 차례의 마감에는 시작하기 전에 세는 3초가 더해져 있다.
  const preparing = !!timed && (!!board || "guesses" in timed) && !!turnEnd && remaining > limit;
  const seconds = preparing ? remaining - limit : remaining;

  const clock = [Math.floor(seconds / 60), seconds % 60]
    .map(value => String(value).padStart(2, "0")).join(":");
  const phase = preparing ? "turn" : turnEnd ? (seconds <= (limit > 60 ? 10 : 3) ? "urgent" : "turn")
    : paused ? "paused" : seconds === 0 ? "elapsed" : seconds <= 10 ? "urgent" : seconds <= 30 ? "soon" : "normal";
  const fraction = preparing ? 1 : Math.min(1, seconds / limit);
  const showThirty = seconds <= 30 && seconds > 27;
  const showTen = seconds <= 10 && seconds > 7;
  const alert = !turnEnd && !paused && (showThirty || showTen);
  const label = preparing ? "시작까지" : timed && turnEnd
    ? (turnOf ? (turnOf.turn === turnOf.mine ? "내 차례" : "상대 차례") : timed.kind === "balance" ? "선택 시간" : timed.kind === "wheel" ? "자동 종료" : "제한 시간")
    : paused ? "일시정지" : seconds === 0 ? "대화 종료" : showThirty ? "30초 남음" : showTen ? "10초 남음" : "남은 시간";
  const gomokuWarning = board?.kind === "gomoku" && board.turn === board.mine &&
    !!turnEnd && !preparing && seconds > 0 && seconds <= 2;
  return <header className="top" data-gomoku-warning={gomokuWarning || undefined}>
    <Cat variant="avatar" alert={alert} />
    <div className="partner-info">
      <h1 className={partnerNickname.length > 6 ? "long-name" : undefined}>{partnerNickname}</h1>
      {partnerTitle && <strong className="partner-title" aria-live="polite">{partnerTitle}</strong>}
      <span><img src="/cats/dot.svg" alt="" />연결됨</span>
    </div>
    {gaming && game.phase === "play" && game.kind === "yacht" &&
      <span className="duo-badge"><GameSticker kind="yacht" />요트 다이스</span>}
    <div className="chat-timer" data-phase={phase}>
      <svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3">
        <circle cx="16" cy="16" r="13" opacity=".16" />
        <circle cx="16" cy="16" r="13" pathLength="100" strokeDasharray="100"
          strokeDashoffset={100 * (1 - fraction)} transform="rotate(-90 16 16)" />
        <path d={paused ? "M13 12v8m6-8v8" : "M16 9v7l5 3"} strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <small role="status" className={alert ? "time-warning" : undefined}>{label}</small>
      <strong role="timer" aria-label={turnEnd ? label + " 남은 시간" : "남은 시간"}>{preparing || (board && turnEnd) ? seconds + "초" : clock}</strong>
    </div>
    {!gaming && <button className="exit" onClick={onExit}>나가기</button>}
  </header>;
}

function ReactionIcon() {
  return <svg viewBox="0 0 32 32" width="28" height="28" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path fill="#ffce85" d="M4 14 5 4l8 5q3-1 6 0l8-5 1 10c6 19-30 19-24 0Z" />
    <path d="M9 16q2-4 4 0m6 0q2-4 4 0m-10 4q1 3 3 0 2 3 3 0M2 19l5 1m18 0 5-1" />
  </svg>;
}

function ReactionPicker({ onPick }: { onPick: (index: number) => void }) {
  const [more, setMore] = useState(false);
  return <div id="reaction-picker" className="reaction-picker" role="group" aria-label="빠른 반응">
    {reactionList.map((text, i) => (more || isEmoji(text)) && <button key={text} type="button"
      className={isEmoji(text) ? "emoji" : undefined} onClick={() => onPick(i)}>{text}</button>)}
    <button type="button" className="more-reactions" aria-expanded={more}
      aria-label={more ? "문구 접기" : "문구 더 보기"} onClick={() => setMore(!more)}>{more ? "−" : "+"}</button>
  </div>;
}

function Composer({ saved, input, signalTyping, onDraft, onSend, onFocus, children }: {
  saved: RefObject<string>;
  input: RefObject<HTMLTextAreaElement | null>;
  signalTyping: (active: boolean) => void;
  onDraft: (active: boolean) => void;
  onSend: (text: string) => void;
  onFocus: () => void;
  children: ReactNode;
}) {
  const [text, setText] = useState(saved.current);
  const lastSignal = useRef(0);
  function draft(value: string) {
    saved.current = value;
    setText(value);
    onDraft(!!value);
    if (!value.trim() || Date.now() - lastSignal.current > 800) {
      lastSignal.current = value.trim() ? Date.now() : 0;
      signalTyping(Boolean(lastSignal.current));
    }
  }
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
  }, [text, input]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    lastSignal.current = 0;
    onSend(text);
    saved.current = "";
    setText("");
    onDraft(false);
  }

  return (
    <form onSubmit={submit}>
      {children}
      <textarea ref={input} onFocus={onFocus} rows={1} enterKeyHint="send" aria-label="메시지" placeholder="메시지를 적어 주세요" value={text}
        onChange={e => draft(e.target.value)} maxLength={MAX_MESSAGE_LENGTH} autoComplete="off"
        onKeyDown={e => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
          e.preventDefault();
          if (!e.repeat) e.currentTarget.form?.requestSubmit();
        }} />
      <button onMouseDown={e => e.preventDefault()} disabled={!text.trim()}>전송</button>
    </form>
  );
}

const MessageLine = memo(function MessageLine({ message, nickname, gaming }: {
  message: ReturnType<typeof useChat>["messages"][number]; nickname: string; gaming: boolean;
}) {
  return <div className={"line " + message.sender + "-line"}>
    {gaming && message.sender === "partner" && <Cat variant="avatar" />}
    <p className={"bubble " + message.sender + (message.reaction && isEmoji(message.text) ? " emoji" : "")}
      aria-label={nickname + ": " + message.text}>{message.text}</p>
    <time>{timeFormat.format(message.sentAt)}</time>
  </div>;
});

export function ChatScreen({ chat, album, onLeave }: { album: ReturnType<typeof useAlbum>; chat: ReturnType<typeof useChat>; onLeave: ChatScreenProps["onLeave"] }) {
  const { messages, myNickname, partnerNickname, typing, changeTopic, send: onSend } = chat;
  const [intro, setIntro] = useState(!chat.againId);
  const [gaming, setGaming] = useState(false);
  const { game, play, games } = chat;
  const panelChat = useMemo(() => ({ game, play, myNickname, partnerNickname, games }),
    [game, play, myNickname, partnerNickname, games]);
  const [expanded, expand] = useState(false);
  const [menu, setMenu] = useState<number>();
  const { results, setResults, startedAt } = chat;
  const [past, setPast] = useState<Game>();
  const historyDialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (past) historyDialog.current?.showModal();
  }, [past]);
  const inlineChat = gaming && (game.phase === "play" || game.phase === "over") && menu !== game.revision;
  const gameNotice = !gaming && (game.phase === "invite" || game.phase === "play");
  const incoming = game.phase === "invite" && game.mine === 2;
  const revealed = game.phase === "play" && game.kind === "balance" && (game.timedOut || game.partnerPick !== null);
  const previous = useRef(game);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const before = previous.current;
    previous.current = game;
    const unready = before.phase === "play" && before.kind === "profile";
    if (game.phase !== "idle") return setNotice("");
    const message = game.reason === "wheelTimeout" ? `${catalog.turnSeconds.wheel}초 동안 진행이 없어 룰렛을 종료했어요.`
      : unready ? "입력을 마치지 않아 게임을 시작하지 않았어요."
      : before.phase === "invite" && before.mine === 1 && game.reason === "decline" ? "상대가 이번 초대를 거절했어요."
      : before.phase === "invite" && before.mine === 2 && game.reason === "cancel" ? "상대가 초대를 취소했어요." : "";
    setNotice(message);
    if (!message) return;
    const timeout = window.setTimeout(() => setNotice(""), 3000);
    return () => window.clearTimeout(timeout);
  }, [game]);
  const swipe = useRef(0);
  // 게임판은 수를 둘 때마다 새로 만들어지므로 반응 상태는 여기에 둔다.
  const canReact = inlineChat;
  const reactionToggle = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const [cooling, setCooling] = useState(false);
  const pickerOpen = picking && canReact;

  function react(index: number) {
    setPicking(false);
    setCooling(true);
    chat.react(index);
    reactionToggle.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!cooling) return;
    const timer = window.setTimeout(() => setCooling(false), REACTION_COOLDOWN);
    return () => window.clearTimeout(timer);
  }, [cooling]);

  useEffect(() => {
    if (!picking) return;
    if (!canReact) return setPicking(false);
    const onPointer = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".reaction-picker, .reaction-toggle")) setPicking(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPicking(false); };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [picking, canReact]);

  function returnToBoard() {
    input.current?.blur();
    go("expand", () => expand(false));
  }
  const closePanel = useCallback(() => {
    input.current?.blur();
    go("panel", () => {
      expand(false);
      setMenu(undefined);
      setGaming(false);
    });
  }, []);
  function openGame() {
    go("panel", () => {
      setMenu(game.phase === "over" ? game.revision : undefined);
      setGaming(true);
    });
  }
  useEffect(() => {
    if (game.phase === "idle" && game.reason === "wheelTimeout") closePanel();
  }, [game, closePanel]);
  const [introTaps, setIntroTaps] = useState(0);
  const [drafting, setDrafting] = useState(false);
  const [sendingGreeting, setSendingGreeting] = useState(false);
  const [direct, setDirect] = useState(false);
  const [unread, setUnread] = useState(false);
  const follow = useRef(true);
  const [received, setReceived] = useState(false);
  const topic = chat.topic;
  // 이전 서버는 주제 변경 시 revision만 전달한다.
  const fallbackIndex = ((chat.topicOffset ?? 0) + topic.revision) % topics.length;
  const topicTitle = topics[topic.topicIndex ?? fallbackIndex] ?? topics[fallbackIndex] ?? topics[0];
  const input = useRef<HTMLTextAreaElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [showCloset, setShowCloset] = useState(false);
  useLayoutEffect(() => {
    if (incoming) {
      historyDialog.current?.close();
      setShowCloset(false);
    }
  }, [incoming]);
  useScreenBack(showCloset ? undefined : () => {
    if (historyDialog.current?.open) closeSheet(historyDialog.current);
    else if (pickerOpen) setPicking(false);
    else if (expanded) returnToBoard();
    else if (gaming) closePanel();
    else if (dialog.current?.open) closeSheet(dialog.current);
    else if (dialog.current) dialog.current.showModal();
    else setIntro(false);
  });
  const log = useRef<HTMLDivElement>(null);
  const first = !chat.againId && !messages.length && !results.length;
  useLayoutEffect(() => {
    if (game.phase !== "over") return;
    const label = game.kind === "wheel" ? game.items[game.index!]
      : game.kind === "balance" ? "일치율 " + score(game)
      : !game.winner ? "무승부"
      : game.reason === "timeout" ? (game.winner === game.mine ? "시간승" : "시간패")
      : game.winner === game.mine ? "승리!" : "패배";
    setResults(prev => prev.at(-1)?.session === startedAt && prev.at(-1)?.game.revision === game.revision ? prev :
      [...prev, { session: startedAt, game, kind: game.kind, index: messages.length, label }]);
  }, [game, messages.length, startedAt, setResults]);

  const history = useMemo(() => {
    if (gaming && !expanded) return new Map<number, ReactNode[]>();
    const groups = new Map<number, ReactNode[]>();
    for (const r of results) {
      const latest = r === results.at(-1) && !gaming && !gameNotice;
      const group = groups.get(r.index) ?? [];
      group.push(<article className={latest ? "game-result" : "game-result past"} key={r.session + ":" + r.game.revision}>
        <button className="review-link" onClick={() => setPast(r.game)}>
          <strong>{names[r.kind]} · {r.label}</strong>
          <span>{latest ? "결과 보기" : "›"}</span>
        </button>
        {latest && <button className="rematch" onClick={() => {
          play({ action: "invite", kind: r.kind, turnSeconds: "turnSeconds" in r.game ? r.game.turnSeconds : undefined });
          go("panel", () => setGaming(true));
        }}>한 판 더</button>}
      </article>);
      groups.set(r.index, group);
    }
    return groups;
  }, [gaming, expanded, results, gameNotice, play]);
  // Keep the complete accessible history. Let the browser skip layout and paint
  // for whole offscreen groups while preserving their measured scroll size.
  const messageGroups = useMemo(() => {
    const groups = [];
    for (let start = 0; start < messages.length; start += 20) {
      groups.push(<div className={start + 20 < messages.length ? "message-group older" : "message-group"} key={start}>
        {messages.slice(start, start + 20).map((message, i) => (
          <Fragment key={i}>
            <MessageLine message={message} gaming={gaming} nickname={message.sender === "me" ? myNickname : partnerNickname} />
            {history.get(start + i + 1)}
          </Fragment>
        ))}
      </div>);
    }
    return groups;
  }, [messages, gaming, myNickname, partnerNickname, history]);
  const last = messages.at(-1);

  const chatPage = useRef<HTMLElement>(null);
  // 게임판 옆에 채팅이 보이면 입력 중에도 두 화면을 유지한다.
  function needsFullChat() {
    const page = chatPage.current;
    if (!gaming || inlineChat || !page) return false;
    return getComputedStyle(page).getPropertyValue("--chat-layout").trim() !== "split";
  }
  const [repeated] = useState(!!chat.againId); // 같은 상대와 이어진 방은 연결 화면 없이 바로 열린다.
  useLayoutEffect(() => {
    if (repeated) fadeIn(chatPage.current);
  }, [repeated]);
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
    if (last.sender === "partner" && gaming && !expanded) setReceived(true);
    if (follow.current || last.sender === "me") jumpToLatest();
    else setUnread(true);
  }, [last]);

  useEffect(() => {
    if (!received) return;
    if (expanded || !gaming) {
      setReceived(false);
      return;
    }
    const timeout = window.setTimeout(() => setReceived(false), 3000);
    return () => window.clearTimeout(timeout);
  }, [received, last, gaming, expanded]);

  useLayoutEffect(() => {
    const el = log.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (follow.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [first, gaming]);

  // Give the newest bubble room without pushing the board off screen.
  useLayoutEffect(() => {
    const el = log.current;
    const line = el?.querySelector(".message-group:last-of-type .line:last-child, .message-group:has(+ .replying) .line:last-child");
    if (!gaming || expanded || !el || !line) return;
    const resize = () => el.style.setProperty("--latest-height", Math.ceil(line.getBoundingClientRect().height + 10) + "px");
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(line);
    return () => {
      observer.disconnect();
      el.style.removeProperty("--latest-height");
    };
  }, [last, gaming, expanded, typing]);

  // ResizeObserver handles changes to the height of the draft.
  useLayoutEffect(() => {
    const el = log.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [typing, topic, results, gaming, expanded]);

  function sendDraft(text: string) {
    setDirect(false);
    onSend(text);
    if (needsFullChat()) returnToBoard();
    else input.current?.focus({ preventScroll: true });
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

  return <main className={gaming ? expanded ? "chat gaming expanded" : "chat gaming" : "chat"} ref={chatPage} data-inline-chat={inlineChat ? game.kind : undefined}>
    <ChatHeader game={chat.game} timer={chat.clock} partnerNickname={partnerNickname} partnerTitle={chat.partnerTitle} gaming={gaming}
      onExit={() => dialog.current?.showModal()} />
    {!gaming && <button className="chat-closet" aria-haspopup="dialog"
      disabled={!!album.sessionId && !album.closetReady} onClick={() => setShowCloset(true)}>
      <img src={closetImage("master")} alt="" />
      {album.sessionId ? "코디 바꾸기" : "코디 미리보기"} <span aria-hidden="true">›</span>
    </button>}
    {showCloset && <ClosetScreen editing fromHome closet={album.closet} back={() => setShowCloset(false)}
      chat={{ previewOnly: !album.sessionId, apply: chat.updateOutfit }} />}
    {gaming && game.phase !== "idle" && <div className="match-heading" data-game={game.kind}>
      <GameSticker kind={game.kind} />
      <strong>{names[game.kind]}</strong>
      <span>{game.phase === "invite" ? "게임 초대" : game.phase === "over" ? "결과" : "플레이 중"}</span>
    </div>}
    {(gaming || game.phase === "play") &&
      <GamePanel key={"match" in game ? "match" + game.match : game.revision} hidden={!gaming || expanded} notice={notice || undefined} chat={panelChat} close={closePanel} startMenu={menu === game.revision} />}
    {notice && (!gaming || expanded) && <small className="invite-feedback" role="status">{notice}</small>}
    {gaming && <>
      <button type="button" className="chat-handle"
        onPointerDown={e => { swipe.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerUp={e => {
          if (!expanded && e.clientY < swipe.current - 16) closePanel();
          if (e.clientY > swipe.current + 16) returnToBoard();
        }}
        onClick={e => {
          if (e.detail && Math.abs(e.clientY - swipe.current) > 16) return;
          if (expanded) returnToBoard();
          else closePanel();
        }}>
        <span>{expanded ? "게임으로 돌아가기 ↓" : <>게임 접기<span className="fold-arrow"> ↑</span></>}</span>
        {expanded && revealed ? <RoundSummary game={game} /> : expanded && game.phase === "invite"
          ? <InviteTime game={game} /> : <span aria-live="polite">{unread || received ? "새 메시지" : expanded ? gameLabel(game) : ""}</span>}
      </button>
    </>}
    {gameNotice && (incoming ? <div className="game-notice incoming">
      <strong role="status">{names[game.kind]}{game.turnSeconds && ` ${game.turnSeconds}초`} 초대<InviteTime game={game} /></strong>
      <button onClick={() => play({ action: "cancel" })}>다음에</button>
      <button onClick={() => { play({ action: "accept" }); go("panel", () => setGaming(true)); }}>같이 하기</button>
    </div> : <button className="game-notice" onClick={openGame}>
      {revealed ? <RoundSummary game={game} /> : <span>{gameLabel(game)}{game.phase === "invite" && <InviteTime game={game} />}</span>}<span>열기　›</span>
    </button>)}

    {!gaming && <section className="topic" aria-label="추천 대화 주제">
      <div aria-live="polite" aria-atomic="true">
        <small><img src="/cats/paw.svg" alt="" />추천 주제</small>
        <strong key={topic.revision}>{topicTitle}</strong>
      </div>
      <button onClick={changeTopic}>다른 주제</button>
    </section>}

    {first && !gaming ? <section className={"greetings" + (direct ? " direct" : "")}>
      <CatPair className="hello" />
      {drafting ? <h2 className="pen">첫마디를 적고 있어요</h2> : direct ? <>
        <h2 className="pen">자유롭게 말을 걸어 보세요</h2>
        <button className="plain" onClick={() => setDirect(false)}>추천 인사 다시 보기</button>
      </> : <>
      <h2 className="pen">첫마디가 어렵다면</h2>
      <p>인사를 누르면 바로 전송돼요.</p>
      {greetings.map(s => <button key={s} type="button" disabled={sendingGreeting} onClick={() => {
        setSendingGreeting(true);
        onSend(s);
      }}>{s}</button>)}
      <button className="plain" onClick={() => { setDirect(true); input.current?.focus(); }}>직접 쓰기</button>
      </>}
    </section> : <div className="log" ref={log} role="log" aria-label="대화 내역"
      onScroll={({ currentTarget: el }) => {
        follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 32;
        if (follow.current) setUnread(false);
      }}>
      {!gaming ? <div className="connected"><CatPair className="mini" />
        <span>{partnerNickname}님과 연결됐어요</span>
      </div> : !messages.length && (!expanded || first) && !typing && <small>고양이 버튼으로 이모티콘을 보내 보세요.</small>}
      {gaming && <span className="picker-connected">{partnerNickname}님과 연결됐어요</span>}
      {history.get(0)}
      {messageGroups}
      {typing && <div className="replying" role="status">
        <Cat variant="avatar" label="입력 중인 고양이와 놀기" />
        <span className="reply-dots" aria-hidden="true"><i /><i /><i /></span>
        <span>{partnerNickname}님이 입력 중이에요</span>
      </div>}
    </div>}
    {!gaming && first && typing && <small className="initial-typing" role="status">{partnerNickname}님이 입력 중이에요</small>}
    {unread && <button className={gaming && !expanded ? "next picker-next" : "next"} onClick={jumpToLatest}>새 메시지 ↓</button>}
    <div className="reaction-anchor">
      {pickerOpen && <ReactionPicker onPick={react} />}
    </div>
    <Composer saved={chat.draft} input={input} signalTyping={chat.signalTyping} onDraft={setDrafting} onSend={sendDraft}
      onFocus={() => { if (needsFullChat()) expand(true); }}>
      {canReact && <button type="button" ref={reactionToggle} className="reaction-toggle" aria-disabled={cooling} aria-label="빠른 반응"
        aria-expanded={pickerOpen} aria-controls={pickerOpen ? "reaction-picker" : undefined}
        onMouseDown={e => e.preventDefault()} onClick={() => !cooling && setPicking(!pickerOpen)}><ReactionIcon /></button>}
      {!gaming && <button type="button" className="game-open" onClick={openGame}>게임</button>}
    </Composer>
    <dialog className="history-dialog" ref={historyDialog} aria-label="지난 게임 결과" onCancel={cancelSheet} onClose={() => setPast(undefined)}>
      {past && <GamePanel key={past.revision} chat={{ ...chat, game: past }} startMenu={false} archived
        close={() => closeSheet(historyDialog.current)} />}
      <button className="primary" onClick={() => closeSheet(historyDialog.current)}>대화로 돌아가기</button>
    </dialog>
    <dialog ref={dialog} aria-labelledby="leave-title" onCancel={cancelSheet}>
      <h2 id="leave-title">대화를 끝낼까요?</h2>
      <p>나가면 두 사람의 대화가 끝나요.</p>
      <button className="primary" onClick={() => closeSheet(dialog.current)}>계속 대화하기</button>
      <button className="plain" onClick={() => { dialog.current?.close(); onLeave(); }}>나가기</button>
    </dialog>
  </main>;
}
