import { CatProvider, randomPair } from "./Cats";
import { useLayoutEffect, useState } from "react";
import { ChatScreen } from "./screens/ChatScreen";
import { StartScreen, Result } from "./screens/StartScreen";
import { WaitingScreen } from "./screens/WaitingScreen";
import { useChat } from "./useChat";
import "./style.css";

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
  return <CatProvider pair={pair}>
    <ChatFlow onNewPair={() => setPair(randomPair(pair))} />
  </CatProvider>;
}

function ChatFlow({ onNewPair }: { onNewPair: () => void }) {
  useVisibleViewport();
  const chat = useChat();
  const [finished, setFinished] = useState(false);

  function rematch() {
    if (chat.joining) return;
    onNewPair();
    setFinished(false);
    chat.start();
  }

  if (chat.status === "home") {
    if (finished && !chat.notice) return <Result finished title="대화를 마쳤어요"
      detail="나눈 이야기는 저장하지 않았어요." joining={chat.joining}
      onHome={() => { setFinished(false); onNewPair(); }} onStart={rematch} />;
    return <StartScreen joining={chat.joining} notice={chat.notice} onStart={chat.start} />;
  }
  if (chat.status === "waiting") return <WaitingScreen onCancel={chat.cancel} />;
  if (chat.status === "ended") return <Result title={chat.partnerNickname + "님이 나갔어요"}
    detail="대화가 끝나서 더 보낼 수 없어요." joining={chat.joining}
    onStart={rematch} onHome={() => { chat.goHome(); onNewPair(); }} />;

  return <ChatScreen messages={chat.messages} myNickname={chat.myNickname}
    partnerNickname={chat.partnerNickname} onSend={chat.send}
    onLeave={() => { setFinished(true); chat.leave(); }}
  />;
}
