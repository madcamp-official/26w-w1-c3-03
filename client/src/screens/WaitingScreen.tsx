import { Cat } from "../Cats";
import { useEffect, useState } from "react";
import { Masthead, Result } from "./StartScreen";

export function WaitingScreen({ onCancel }: { onCancel: () => void }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(t => t + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (seconds >= 60) return <Result waiting title="조금 더 기다릴까요?" detail="아직 대화할 상대를 찾고 있어요."
    action="계속 기다리기" onStart={() => setSeconds(0)} onHome={onCancel} />;
  return <main className="page waiting">
    <Masthead />
    <h1>다른 쪽에서<br />받아 줄 친구를 찾아요.</h1>
    <div className="ring"><Cat /><img className="dots" src="/cats/dots.svg" alt="" /></div>
    <section><strong>00:{String(seconds).padStart(2, "0")}</strong>
      <p>연결되면 채팅방이 열려요.</p></section>
    <button className="outline" onClick={onCancel}>연결 취소</button>
  </main>;
}
