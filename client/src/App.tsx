import { ChatScreen } from "./screens/ChatScreen";
import { StartScreen } from "./screens/StartScreen";
import { WaitingScreen } from "./screens/WaitingScreen";
import { useChat } from "./useChat";

export function App() {
  const chat = useChat();

  if (chat.status === "home") {
    return (
      <StartScreen
        joining={chat.joining}
        notice={chat.notice}
        onStart={chat.start}
      />
    );
  }

  if (chat.status === "waiting") {
    return <WaitingScreen onCancel={chat.cancel} />;
  }

  return (
    <ChatScreen
      messages={chat.messages}
      myNickname={chat.myNickname}
      partnerNickname={chat.partnerNickname}
      partnerLeft={chat.status === "ended"}
      onSend={chat.send}
      onLeave={chat.leave}
      onRematch={chat.start}
      onHome={chat.goHome}
    />
  );
}
