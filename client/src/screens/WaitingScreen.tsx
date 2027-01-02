import { useScreenBack } from "../useScreenBack";
import { Cat } from "../Cats";
import { useEffect, useState } from "react";
import { Masthead, Result } from "./StartScreen";
import { go } from "../motion";
import { ItemArt, soloGames, WaitingGame, type SoloGame } from "./WaitingGame";

const moods = [
  ["몰입 냥이…?", 0], ["누가 받고 있으려나?", 6], ["다들 코딩 중인가…", 7],
  ["조금만 더 기다려 보자!", 2], ["귀를 쫑긋 세우고 있어!", 3], ["슬슬 심심하다냥…", 5],
] as const;

export function WaitingScreen({ onCancel }: { onCancel: () => void }) {
  const [seconds, setSeconds] = useState(0);
  const [askAt, setAskAt] = useState(60); // 더 기다릴지 묻는 시각
  const [game, setGame] = useState<SoloGame | null>(null);
  function closeGame() {
    go("back", () => {
      setGame(null);
      // 게임을 닫자마자 묻지 않는다.
      setAskAt(at => Math.max(at, seconds + 30));
    });
  }
  useScreenBack(game ? closeGame : onCancel);
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(t => t + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const [line, eyes] = moods[Math.floor(seconds / 10) % moods.length];
  const clock = [seconds / 60, seconds % 60].map(n => String(Math.floor(n)).padStart(2, "0")).join(":");
  if (seconds >= askAt && !game) return <Result waiting title="조금 더 기다릴까요?" detail="아직 대화할 상대를 찾고 있어요."
    action="계속 기다리기" onStart={() => { setSeconds(0); setAskAt(60); }} onHome={onCancel} />;
  // 매칭되는 순간의 전환이 이 고양이의 위치를 쓰므로 게임 중에도 화면을 지우지 않고 숨긴다.
  return <><main className="page waiting" hidden={!!game}>
    <Masthead />
    <h1>다른 쪽에서<br />받아 줄 친구를 찾아요.</h1>
    <div className="ring">
      <Cat expression={eyes} />
      <svg className="dots" viewBox="0 0 96 54" aria-hidden="true">
        <rect width="96" height="54" rx="27" fill="var(--paper)" />
        {[27, 48, 69].map(x => <circle key={x} cx={x} cy="27" r="4.5" />)}
      </svg>
    </div>
    <section><strong>{clock}</strong>
      <p className="pen waiting-line" key={line}>{line}</p>
      <small>연결되면 채팅방이 열려요.</small>
      <div className="solo-games" role="group" aria-label="기다리는 동안 게임하기">
        {(Object.keys(soloGames) as SoloGame[]).map(kind => <button key={kind} onClick={() => go("forward", () => setGame(kind))}>
          {kind === "fish" ? <svg viewBox="0 0 40 40" aria-hidden="true"><ItemArt kind="fish" /></svg> : <b aria-hidden="true">123</b>}
          {soloGames[kind]}</button>)}
      </div></section>
    <button className="outline" onClick={onCancel}>연결 취소</button>
  </main>
    {game && <WaitingGame kind={game} clock={clock} onClose={closeGame} />}</>;
}
