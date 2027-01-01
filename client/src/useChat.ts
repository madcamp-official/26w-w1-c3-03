import { useEffect, useRef, useState } from "react";
import { socket } from "./socket";
import {
  MAX_MESSAGE_LENGTH,
  type ChatTimer,
  type GameState,
  type MatchInfo,
  type Message,
  type Status,
  type Topic,
} from "./types";

import catalog from "../../server/catalog.json";
// 게임이 열려 있는 시간은 빼고 센다.
const CHAT_DURATION = catalog.chatSeconds * 1000;
// 상대의 타이머가 조금 먼저 끝나 partner_left가 와도 시간 종료로 본다.
const TIMEOUT_TOLERANCE = 2_000;

const initialTopic: Topic = { round: 0, choice: 0, start: 0, revision: 0 };

export function useChat() {
  const [status, setStatus] = useState<Status>("home");
  const [joining, setJoining] = useState(false);
  const [notice, setNotice] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [topics, setTopics] = useState([initialTopic]);
  const [typing, setTyping] = useState(false);
  // deadline에 대화를 끝낸다. 게임 중에는 pausedAt에 멈춘 시각을 두고, 닫으면 멈춘 만큼 미룬다.
  const [timer, setTimer] = useState<ChatTimer>({ deadline: 0, pausedAt: null });
  const [endedAt, setEndedAt] = useState(0);
  const [timedOut, setTimedOut] = useState(false);
  const [match, setMatch] = useState<MatchInfo>({
    startedAt: 0,
    myNickname: "",
    partnerNickname: "",
  });

  // 이벤트가 연달아 오면 렌더링 전에 다음 이벤트가 처리될 수 있다.
  // 그래서 최신 값은 ref에서 읽고, 화면에는 state로 보여준다.
  const statusRef = useRef<Status>("home");
  const timerRef = useRef(timer);
  const preference = useRef(0);
  const joiningRef = useRef(false); // 시작을 누른 뒤 waiting을 받을 때까지 true

  function changeStatus(next: Status) {
    statusRef.current = next;
    setStatus(next);
  }

  function changeTimer(next: ChatTimer) {
    timerRef.current = next;
    setTimer(next);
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
      // 휴대폰 시계가 서버와 다르면 대화가 일찍 끝날 수 있어 받은 시각부터 센다.
      const startedAt = Date.now();
      setMatch({ ...data, startedAt });
      changeTimer({ deadline: startedAt + CHAT_DURATION, pausedAt: null });
      setTimedOut(false);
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

    function onExpired() {
      if (statusRef.current !== "chatting") return;
      setTimedOut(true);
      setEndedAt(timerRef.current.deadline);
      changeStatus("ended");
    }

    function onPartnerLeft() {
      if (statusRef.current !== "chatting") return;
      const { deadline, pausedAt } = timerRef.current;
      if (pausedAt === null && Date.now() >= deadline - TIMEOUT_TOLERANCE) {
        setTimedOut(true);
        setEndedAt(deadline);
      } else {
        setEndedAt(Date.now());
      }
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

    // 게임 자체는 useGame이 맡고, 여기서는 대화 시간만 멈추거나 이어 간다.
    function onGameState(game: GameState | null) {
      if (statusRef.current !== "chatting") return;
      const { deadline, pausedAt } = timerRef.current;
      if (game && pausedAt === null) {
        changeTimer({ deadline, pausedAt: Date.now() });
      } else if (!game && pausedAt !== null) {
        changeTimer({ deadline: deadline + Date.now() - pausedAt, pausedAt: null });
      }
    }

    socket.on("game_state", onGameState);
    socket.on("typing", onTyping);
    socket.on("topic_changed", onTopic);
    socket.on("connect", onConnect);
    socket.on("connect_error", onConnectError);
    socket.on("disconnect", onDisconnect);
    socket.on("waiting", onWaiting);
    socket.on("matched", onMatched);
    socket.on("new_message", onNewMessage);
    socket.on("room_expired", onExpired);
    socket.on("partner_left", onPartnerLeft);

    return () => {
      window.clearTimeout(timeout);
      socket.off("game_state", onGameState);
      socket.off("typing", onTyping);
      socket.off("topic_changed", onTopic);
      socket.off("connect", onConnect);
      socket.off("connect_error", onConnectError);
      socket.off("disconnect", onDisconnect);
      socket.off("waiting", onWaiting);
      socket.off("matched", onMatched);
      socket.off("new_message", onNewMessage);
      socket.off("room_expired", onExpired);
      socket.off("partner_left", onPartnerLeft);
      socket.disconnect();
    };
  }, []);

  // 2분이 지나면 방에서 나가고 대화를 끝낸다. 게임 중에는 끝내지 않는다.
  useEffect(() => {
    if (status !== "chatting" || timer.pausedAt !== null) return;
    const end = timer.deadline;
    let timeout: number;
    // 탭이 숨겨져 타이머가 늦게 실행돼도 실제 경과 시간으로 확인한다.
    function check() {
      window.clearTimeout(timeout);
      // 다시 그리기 전에 게임이 열렸을 수 있어 최신 값을 확인한다.
      if (statusRef.current !== "chatting" || timerRef.current.pausedAt !== null) return;
      const remaining = end - Date.now();
      if (remaining > 0) {
        timeout = window.setTimeout(check, remaining);
        return;
      }
      socket.emit("leave_room");
      setTimedOut(true);
      setEndedAt(end);
      changeStatus("ended");
    }
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", check);
    };
  }, [status, timer]);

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
    timer,
    endedAt,
    timedOut,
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
