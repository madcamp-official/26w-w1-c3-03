import { useRef, useState } from "react";
import "./gameReactions.css";

const reactions = [
  ["😹", "ㅋㅋㅋ"], ["👏", "나이스"], ["😮", "대박"],
  ["😿", "아깝다"], ["🤔", "잠깐만"], ["😼", "한 판 더?"],
].map(([emoji, label]) => ({ emoji, label, message: emoji + " " + label }));

export function isGameReaction(text: string) {
  return reactions.some(reaction => reaction.message === text);
}

export function GameReactions({ send }: { send: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

  return <div className="game-reactions" onKeyDown={e => {
    if (open && e.key === "Escape") {
      setOpen(false);
      toggle.current?.focus();
    }
  }}>
    <button type="button" ref={toggle} className="reaction-toggle" aria-expanded={open}
      aria-label={open ? "메시지 입력으로 돌아가기" : "게임 이모티콘 열기"}
      onClick={() => setOpen(!open)}>
      <svg viewBox="0 0 32 32" width="28" height="28" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {open ? <>
          <rect x="3" y="7" width="26" height="18" rx="4" />
          <path d="M8 12h1m4 0h1m4 0h1m4 0h1M8 16h1m4 0h1m4 0h1m4 0h1M11 20h10" />
        </> : <>
          <path fill="#ffce85" d="M4 14 5 4l8 5q3-1 6 0l8-5 1 10c6 19-30 19-24 0Z" />
          <path d="M9 16q2-4 4 0m6 0q2-4 4 0m-10 4q1 3 3 0 2 3 3 0M2 19l5 1m18 0 5-1" />
        </>}
      </svg>
    </button>
    {open && <div role="group" aria-label="누르면 바로 전송" className="reaction-list">
      {reactions.map(({ emoji, label, message }) =>
        <button key={label} type="button" aria-label={label + " 보내기"} onClick={() => {
          send(message);
          setOpen(false);
          toggle.current?.focus({ preventScroll: true });
        }}>
          <span aria-hidden="true">{emoji}</span>{label}
        </button>
      )}
    </div>}
  </div>;
}
