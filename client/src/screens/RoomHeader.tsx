import { useEffect, useId, useRef, useState } from "react";
import type { ChatTimer } from "../types";
import { Cat } from "../Cats";
import { useScreenBack } from "../useScreenBack";

// 채팅 화면과 게임 화면이 함께 쓰는 상단 줄과 나가기 확인창.
// 게임에 가려진 채팅 화면은 active를 false로 두어 뒤로가기에 반응하지 않게 한다.
export function RoomHeader({ active = true, timer, partnerNickname, onLeave }: {
  active?: boolean; timer: ChatTimer; partnerNickname: string; onLeave: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId(); // 가려진 채팅 화면에도 같은 창이 있어 id가 겹치지 않게 한다.
  const { deadline, pausedAt } = timer;
  const paused = pausedAt !== null;
  const secondsLeft = () => Math.ceil(Math.max(0, deadline - (pausedAt ?? Date.now())) / 1000);
  const [seconds, setSeconds] = useState(secondsLeft);

  useEffect(() => {
    let timeout: number;
    // 탭이 숨겨져 타이머가 늦게 실행돼도 실제 경과 시간으로 보정한다.
    function update() {
      window.clearTimeout(timeout);
      const next = secondsLeft();
      setSeconds(next);
      if (next > 0 && !paused) {
        timeout = window.setTimeout(update, deadline - Date.now() - (next - 1) * 1000);
      }
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", update);
    };
  }, [deadline, pausedAt]);

  // 확인창을 연 채로 상대가 게임을 시작하면, 가려진 확인창이 게임 화면을 막지 않게 닫는다.
  useEffect(() => {
    if (!active) dialog.current?.close();
  }, [active]);
  useScreenBack(active ? () => {
    if (dialog.current?.open) dialog.current.close();
    else dialog.current?.showModal();
  } : undefined);

  const clock = [Math.floor(seconds / 60), seconds % 60]
    .map(value => String(value).padStart(2, "0")).join(":");
  const phase = paused ? "paused" : seconds === 0 ? "elapsed" : seconds <= 10 ? "urgent" : seconds <= 30 ? "soon" : "normal";
  const showThirty = !paused && seconds <= 30 && seconds > 27;
  const showTen = !paused && seconds <= 10 && seconds > 7;
  const alert = showThirty || showTen;
  const label = paused ? "게임 중" : seconds === 0 ? "대화 종료" : showThirty ? "30초 남았냥!" : showTen ? "10초 남았냥!" : "남은 시간";
  return <><header className="top">
    <Cat avatar alert={alert} />
    <div className="partner-info">
      <h1 className={partnerNickname.length > 6 ? "long-name" : undefined}>{partnerNickname}</h1>
      <span><img src="/cats/dot.svg" alt="" />연결됨</span>
    </div>
    <div className="chat-timer" data-phase={phase}>
      <small role="status">{label}</small>
      <strong role="timer" aria-label="남은 시간">{clock}</strong>
    </div>
    <button className="exit" onClick={() => dialog.current?.showModal()}>나가기</button>
  </header>
    <dialog ref={dialog} aria-labelledby={titleId}>
      <h2 id={titleId}>대화를 끝낼까요?</h2>
      <p>대화는 서버에 저장돼요.<br />이 방에는 다시 들어올 수 없어요.</p>
      <button className="primary" onClick={() => dialog.current?.close()}>{paused ? "계속 게임하기" : "계속 대화하기"}</button>
      <button className="plain" onClick={onLeave}>나가기</button>
    </dialog>
  </>;
}
