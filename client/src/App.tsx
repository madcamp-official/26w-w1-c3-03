import catalog from "../../server/catalog.json";
import { useAlbum } from "./useAlbum";
import { TrackAchievement } from "./achievements";
import { AlbumScreen } from "./screens/AlbumScreen";
import { CatProvider, randomPair } from "./Cats";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChatScreen } from "./screens/ChatScreen";
import { StartScreen, Result } from "./screens/StartScreen";
import { WaitingScreen } from "./screens/WaitingScreen";
import { registerPastRecords } from "./screens/soloRecords";
import { useChat } from "./useChat";
import { go } from "./motion";
import "./style.css";
import "./transitions.css";
import "./motion.css";
import "./desktop.css";

// Chrome device emulation and the soft keyboard can shrink the visible
// viewport independently of the layout viewport. Keep all screens in sync.
function useVisibleViewport() {
  useLayoutEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const style = document.documentElement.style;
    const sync = () => {
      style.setProperty("--visible-width", view.width + "px");
      style.setProperty("--visible-height", view.height + "px");
      style.setProperty("--view-left", view.offsetLeft + "px");
      style.setProperty("--view-top", view.offsetTop + "px");
    };
    sync();
    view.addEventListener("resize", sync);
    view.addEventListener("scroll", sync);
    window.addEventListener("resize", sync);
    return () => {
      view.removeEventListener("resize", sync);
      view.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      for (const key of ["--visible-width", "--visible-height", "--view-left", "--view-top"]) {
        style.removeProperty(key);
      }
    };
  }, []);
}

export function App() {
  const [pair, setPair] = useState(() => randomPair());
  const chat = useChat();
  const inRoom = !chat.joining && (chat.status === "chatting" || chat.status === "ended");
  function catIndex(name: string) {
    const index = catalog.cats.findIndex(([cat]) => cat === name);
    return inRoom && index >= 0 ? index : pair;
  }
  const current = catIndex(chat.partnerNickname);
  // 빠른 반응만 주고받은 것은 대화로 치지 않는다.
  const exchanged = chat.messages.some(m => m.sender === "me" && !m.reaction) &&
    chat.messages.some(m => m.sender === "partner" && !m.reaction);
  const album = useAlbum(exchanged && inRoom, current);
  const { updateTitle } = chat;
  const { equipped } = album.achievements;
  useEffect(() => updateTitle(equipped), [updateTitle, equipped]);
  const member = album.isAdmin ? null : album.username;
  useEffect(() => { if (member) void registerPastRecords(); }, [member]);
  const { track, badge } = album.achievements;
  const { refresh } = album;
  useEffect(() => {
    if (chat.sessionEnded) void refresh(); // 화면의 로그인 상태도 바로 해제한다.
  }, [chat.sessionEnded, refresh]);
  useEffect(() => {
    if (album.busy) return;
    const hour = new Date().getHours();
    if (hour >= 2 && hour < 5) track("night");
  }, [album.busy, album.username, track]);
  const lastResult = useRef("");
  useEffect(() => {
    const game = chat.game;
    if (game.phase !== "over") return;
    const id = chat.startedAt + ":" + game.revision;
    if (lastResult.current === id) return;
    lastResult.current = id;
    if (game.kind === "wheel") return;
    if (game.kind === "balance") {
      if (game.matches === game.rounds) track("perfect");
      return;
    }
    if (game.winner === game.mine) track("wins");
    else track(game.winner ? "loss" : game.kind === "tic" ? "draw" : "tie");
  }, [chat.game, chat.startedAt, track]);
  function newPair() {
    const next = randomPair(pair);
    setPair(next);
    return next;
  }
  return <CatProvider pair={current} caller={catIndex(chat.myNickname)} outfit={album.closet.outfit} partner={inRoom ? chat.partnerOutfit : undefined}>
    <TrackAchievement.Provider value={track}>
      <ChatFlow chat={chat} album={album} exchanged={exchanged} pair={current} onNewPair={newPair} />
      {badge && <div key={badge} className="achievement-toast" role="status">★ {badge}</div>}
    </TrackAchievement.Provider>
  </CatProvider>;
}

// 대기 화면에서 보이던 그림의 위치와 잘린 영역을 연결 성공 화면의 첫 프레임으로 사용한다.
function useMatchTransition(status: ReturnType<typeof useChat>["status"]) {
  const previous = useRef<{ art: DOMRect; crop: DOMRect } | null>(null);
  useLayoutEffect(() => {
    if (status === "waiting") {
      const crop = document.querySelector(".waiting .caller .cat-crop");
      const art = crop?.querySelector(".cat-art");
      if (!crop || !art) return;
      const measure = () => {
        previous.current = art.isConnected
          ? { art: art.getBoundingClientRect(), crop: crop.getBoundingClientRect() }
          : null;
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(crop);
      window.addEventListener("scroll", measure, true);
      return () => {
        observer.disconnect();
        window.removeEventListener("scroll", measure, true);
      };
    }

    const from = previous.current;
    previous.current = null;
    if (status !== "chatting" || !from || !from.art.width ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const pair = document.querySelector(".matched .match .cat-art");
    if (!pair) return;
    const to = pair.getBoundingClientRect();
    const { art, crop } = from;
    const scale = art.width / to.width;
    // 오른쪽과 아래쪽의 경계를 그라데이션으로 열어 실과 발이 부드럽게 나타나게 한다.
    const mask = "linear-gradient(to right, black 86%, transparent 100%), linear-gradient(to bottom, black 86%, transparent 100%)";
    const width = (crop.right - art.left) / scale;
    const height = (crop.bottom - art.top) / scale;
    const motion = pair.animate([
      { transform: `translate(${art.left - to.left}px, ${art.top - to.top}px) scale(${scale})`,
        maskImage: mask, maskSize: `${width}px 100%, 100% ${height}px` },
      { transform: "translate(0, 0) scale(1)", maskImage: mask, maskSize: "117% 100%, 100% 117%" },
    ], { duration: 640, easing: "cubic-bezier(.33, 0, .16, 1)" });
    return () => motion.cancel();
  }, [status]);
}

function ChatFlow({ chat, album, exchanged, pair, onNewPair }: {
  album: ReturnType<typeof useAlbum>; exchanged: boolean;
  chat: ReturnType<typeof useChat>; pair: number; onNewPair: () => number;
}) {
  useVisibleViewport();
  // 서버의 waiting 응답을 기다리는 동안에도 대기 화면을 유지한다.
  const screen = chat.joining ? "waiting" : chat.status;
  useMatchTransition(screen);
  const [showCard, setShowCard] = useState(false);

  function rematch() {
    if (chat.joining) return;
    go("forward", () => {
      setShowCard(false);
      chat.start(onNewPair(), album.achievements.equipped, album.sessionId, album.closet.outfit);
    });
  }

  function home() {
    go("back", () => {
      setShowCard(false);
      chat.goHome();
      onNewPair();
    });
  }

  if (showCard) return <AlbumScreen album={album} initial={pair} home={home}
    start={rematch} />;
  const seconds = Math.max(0, Math.floor(chat.elapsedMs / 1000));
  const summary = {
    duration: (seconds >= 60 ? Math.floor(seconds / 60) + "분 " : "") + seconds % 60 + "초",
    discovery: exchanged && album.entries[pair]?.count === 1 ? chat.partnerNickname : undefined,
    openCard: () => go("forward", () => { chat.dismissAgain(); album.markRead(pair); setShowCard(true); }),
  };
  if (screen === "home") return <StartScreen album={album} joining={chat.joining} notice={chat.notice}
    onStart={() => go("forward", () => chat.start(pair, album.achievements.equipped, album.sessionId, album.closet.outfit))} />;
  // 전환을 준비하는 사이에 매칭되면 cancel은 아무 일도 하지 않는다. 그때는 방에서 나와 홈으로 간다.
  if (screen === "waiting") return <WaitingScreen onCancel={() => go("back", () => {
    chat.cancel();
    chat.leave();
    chat.goHome();
  })} />;
  if (screen === "ended" && chat.notice) return <Result finished title="대화가 종료됐어요"
    detail={chat.notice} joining={chat.joining} onStart={rematch} {...summary} onHome={home} />;
  if (screen === "ended") return <Result finished={chat.left || chat.timedOut}
    title={chat.timedOut ? "대화 시간이 끝났어요" : chat.left ? "대화를 마쳤어요" : chat.partnerNickname + "님이 나갔어요"}
    detail="이 방에는 다시 들어올 수 없어요." joining={chat.joining}
    preferNew={!chat.timedOut} again={chat.again} partner={chat.partnerNickname} onAgain={chat.requestAgain} onDismiss={chat.dismissAgain}
    onStart={rematch} {...summary} duration={chat.timedOut ? catalog.chatSeconds / 60 + "분" : summary.duration} onHome={home} />;

  return <ChatScreen chat={chat} album={album} onLeave={() => go("forward", chat.leave)} />;
}
