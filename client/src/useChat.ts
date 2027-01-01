import { useEffect, useRef, useState } from "react";
import { socket } from "./socket";
import {
  MAX_MESSAGE_LENGTH,
  type MatchInfo,
  type Message,
  type Status,
  type Topic,
} from "./types";

const initialTopic: Topic = { round: 0, choice: 0, start: 0, revision: 0 };

export function useChat() {
  const [status, setStatus] = useState<Status>("home");
  const [joining, setJoining] = useState(false);
  const [notice, setNotice] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [topics, setTopics] = useState([initialTopic]);
  const [typing, setTyping] = useState(false);
  const [endedAt, setEndedAt] = useState(0);
  const [match, setMatch] = useState<MatchInfo>({
    startedAt: 0,
    myNickname: "",
    partnerNickname: "",
  });

  // 이벤트가 연달아 오면 렌더링 전에 다음 이벤트가 처리될 수 있다.
  // 그래서 최신 값은 ref에서 읽고, 화면에는 state로 보여준다.
  const statusRef = useRef<Status>("home");
  const preference = useRef(0);
  const joiningRef = useRef(false); // 시작을 누른 뒤 waiting을 받을 때까지 true

  function changeStatus(next: Status) {
    statusRef.current = next;
    setStatus(next);
  }

  function changeJoining(next: boolean) {
    joiningRef.current = next;
    setJoining(next);
  }

  useEffect(() => {
    function onConnect() {
      if (joiningRef.current) socket.emit("join_queue", { cat: preference.current });
    }

    function onConnectError() {
      changeJoining(false);
      setNotice("서버에 연결하지 못했어요. 다시 시도해 주세요.");
    }

    function onDisconnect() {
      changeJoining(false);
      changeStatus("home");
      setNotice("연결이 끊겼어요. 다시 시작해 주세요.");
    }

    function onWaiting() {
      if (!joiningRef.current) return;
      changeJoining(false);
      changeStatus("waiting");
    }

    function onMatched(data: MatchInfo) {
      if (statusRef.current !== "waiting") {
        // 취소와 매칭이 겹친 경우: 화면은 그대로 두고 방에서 나간다.
        socket.emit("leave_room");
        // 그 사이 다시 시작을 눌렀다면, 방에 있어서 무시된 요청을 다시 보낸다.
        if (joiningRef.current) socket.emit("join_queue", { cat: preference.current });
        return;
      }
      setMatch(data);
      setTopics([initialTopic]);
      onTyping(false);
      setMessages([]);
      changeStatus("chatting");
    }

    function onNewMessage(message: Message) {
      if (statusRef.current !== "chatting") return;
      if (message.sender === "partner") onTyping(false);
      setMessages((prev) => [...prev, message]);
    }

    function onPartnerLeft() {
      if (statusRef.current !== "chatting") return;
      setEndedAt(Date.now());
      changeStatus("ended");
    }

    let timeout: number;
    function onTyping(active: boolean) {
      window.clearTimeout(timeout);
      setTyping(active);
      if (active) timeout = window.setTimeout(() => setTyping(false), 3000);
    }
    function onTopic(topic: Topic) {
      if (statusRef.current === "chatting") {
        setTopics(prev => [...prev.filter(t => t.start < topic.start), topic]);
      }
    }

    socket.on("typing", onTyping);
    socket.on("topic_changed", onTopic);
    socket.on("connect", onConnect);
    socket.on("connect_error", onConnectError);
    socket.on("disconnect", onDisconnect);
    socket.on("waiting", onWaiting);
    socket.on("matched", onMatched);
    socket.on("new_message", onNewMessage);
    socket.on("partner_left", onPartnerLeft);

    return () => {
      window.clearTimeout(timeout);
      socket.off("typing", onTyping);
      socket.off("topic_changed", onTopic);
      socket.off("connect", onConnect);
      socket.off("connect_error", onConnectError);
      socket.off("disconnect", onDisconnect);
      socket.off("waiting", onWaiting);
      socket.off("matched", onMatched);
      socket.off("new_message", onNewMessage);
      socket.off("partner_left", onPartnerLeft);
      socket.disconnect();
    };
  }, []);

  // "대화 시작"과 "새 상대 찾기"가 함께 쓴다.
  function start(cat: number) {
    if (joiningRef.current) return;
    if (statusRef.current !== "home" && statusRef.current !== "ended") return;
    preference.current = cat;
    changeJoining(true);
    setNotice("");
    if (socket.connected) socket.emit("join_queue", { cat: preference.current });
    else socket.connect(); // 연결되면 onConnect에서 join_queue를 보낸다.
  }

  function cancel() {
    if (statusRef.current !== "waiting" && !joiningRef.current) return;
    changeJoining(false);
    if (socket.connected) socket.emit("leave_queue");
    else socket.disconnect();
    changeStatus("home");
  }

  function send(text: string) {
    if (statusRef.current !== "chatting") return;
    const trimmed = text.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!trimmed) return;
    // 목록에는 new_message를 받았을 때만 추가한다.
    socket.emit("send_message", { text: trimmed });
  }

  function leave() {
    if (statusRef.current !== "chatting") return;
    setEndedAt(Date.now());
    socket.emit("leave_room");
    changeStatus("home");
  }

  function goHome() {
    if (statusRef.current !== "ended") return;
    // 새 상대 찾기를 누른 직후라면 대기열 등록도 취소한다.
    if (joiningRef.current) {
      socket.emit("leave_queue");
      changeJoining(false);
    }
    changeStatus("home");
  }

  return {
    status,
    joining,
    notice,
    messages,
    ...match,
    endedAt,
    typing,
    topics,
    changeTopic: (next: boolean) => socket.emit("change_topic", {
      action: next ? "next" : "swap", revision: topics.at(-1)!.revision,
    }),
    signalTyping: (active: boolean) => socket.volatile.emit("typing", active),
    start,
    cancel,
    send,
    leave,
    goHome,
  };
}
