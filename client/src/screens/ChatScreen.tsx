import { useState, type FormEvent } from "react";
import { MAX_MESSAGE_LENGTH, type ChatScreenProps } from "../types";

// B가 이어서 만들 임시 화면. props는 types.ts의 ChatScreenProps를 따른다.
export function ChatScreen({
  messages,
  myNickname,
  partnerNickname,
  partnerLeft,
  onSend,
  onLeave,
  onRematch,
  onHome,
}: ChatScreenProps) {
  const [text, setText] = useState("");

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    onSend(text);
    setText("");
  }

  return (
    <main>
      <header>
        <h1>{partnerNickname}</h1>
        <p>내 별명: {myNickname}</p>
        {!partnerLeft && (
          <button type="button" onClick={onLeave}>
            나가기
          </button>
        )}
      </header>

      <ul>
        {messages.map((message, index) => (
          <li key={index}>
            {message.sender === "me" ? myNickname : partnerNickname}:{" "}
            {message.text}
          </li>
        ))}
      </ul>

      {partnerLeft && (
        <section>
          <p role="status">상대가 나갔어요.</p>
          <button type="button" onClick={onRematch}>
            새 상대 찾기
          </button>
          <button type="button" onClick={onHome}>
            홈으로
          </button>
        </section>
      )}

      <form onSubmit={handleSubmit}>
        <input
          aria-label="메시지"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={MAX_MESSAGE_LENGTH}
          disabled={partnerLeft}
        />
        <button type="submit" disabled={partnerLeft || !text.trim()}>
          보내기
        </button>
      </form>
    </main>
  );
}
