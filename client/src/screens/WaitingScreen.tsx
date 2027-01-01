import { useScreenBack } from "../useScreenBack";
import { Cat } from "../Cats";
import { useEffect, useState } from "react";
import { Masthead, Result } from "./StartScreen";

const moods = [
  ["몰입 냥이…?", 0], ["누가 받고 있으려나?", 6], ["다들 코딩 중인가…", 7],
  ["조금만 더 기다려 보자!", 2], ["귀를 쫑긋 세우고 있어!", 3], ["슬슬 심심하다냥…", 5],
] as const;

export function WaitingScreen({ onCancel }: { onCancel: () => void }) {
  useScreenBack(onCancel);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(t => t + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const [line, eyes] = moods[Math.floor(seconds / 10) % moods.length];
  if (seconds >= 60) return <Result waiting title="조금 더 기다릴까요?" detail="아직 대화할 상대를 찾고 있어요."
    action="계속 기다리기" onStart={() => setSeconds(0)} onHome={onCancel} />;
  return <main className="page waiting">
    <Masthead />
    <h1>다른 쪽에서<br />받아 줄 친구를 찾아요.</h1>
    <div className="ring">
      <Cat expression={eyes} />
      <svg className="dots" viewBox="0 0 96 54" aria-hidden="true">
        <rect width="96" height="54" rx="27" fill="var(--paper)" />
        {[27, 48, 69].map(x => <circle key={x} cx={x} cy="27" r="4.5" />)}
      </svg>
    </div>
    <section><strong>00:{String(seconds).padStart(2, "0")}</strong>
      <p className="pen waiting-line" key={line}>{line}</p>
      <small>연결되면 채팅방이 열려요.</small></section>
    <button className="outline" onClick={onCancel}>연결 취소</button>
  </main>;
}
