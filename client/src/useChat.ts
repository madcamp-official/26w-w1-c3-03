import { useCallback, useEffect, useRef, useState } from "react";
import { socket } from "./socket";
import {
  MAX_MESSAGE_LENGTH,
  newGames,
  type Again,
  type MatchInfo,
  type Game,
  type GameResult,
  type GameAction,
  type Message,
  type Reaction,
  type Status,
  type Topic,
} from "./types";

import catalog from "../../server/catalog.json";
const CHAT_DURATION = catalog.chatSeconds * 1000;

const initialTopic: Topic = { revision: 0, topicIndex: 0 };

export function useChat() {
  const [status, setStatus] = useState<Status>("home");
  const [joining, setJoining] = useState(false);
  const [notice, setNotice] = useState("");
  const [results, setResults] = useState<GameResult[]>([]);
  const draft = useRef("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [game, setGame] = useState<Game>({ phase: "idle", revision: 0 });
  const [topic, setTopic] = useState(initialTopic);
  const [typing, setTyping] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [clock, setClock] = useState({ remainingMs: CHAT_DURATION, runningSince: 0 });
  const [left, setLeft] = useState(false);
  const [again, setAgain] = useState<(Again & { until: number }) | null>(null);
  const consent = useRef<string | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(0); // 서버가 세션 종료로 대기를 취소한 횟수
  const [match, setMatch] = useState<MatchInfo>({
    startedAt: 0,
    topicOffset: 0,
    myNickname: "",
    partnerNickname: "",
  });

  // 이벤트가 연달아 오면 렌더링 전에 다음 이벤트가 처리될 수 있다.
  // 그래서 최신 값은 ref에서 읽고, 화면에는 state로 보여준다.
  const statusRef = useRef<Status>("home");
  const clockRef = useRef(clock);
  const preference = useRef<{ cat: number; outfit?: string[]; title?: string; sessionId?: string }>({ cat: 0 });
  const joiningRef = useRef(false); // 시작을 누른 뒤 waiting을 받을 때까지 true
  const retryTimer = useRef<number | undefined>(undefined);
  const deadline = useRef<number | undefined>(undefined);

  function beginRetryWindow() {
    if (deadline.current !== undefined) return;
    deadline.current = window.setTimeout(() => {
      if (!joiningRef.current) return;
      stopRetry();
      changeJoining(false);
      changeStatus("home");
      socket.disconnect();
      window.flowBoot?.report("queue");
      setNotice("서버에 연결하지 못했어요. 다시 시도해 주세요.");
    }, 30000);
  }

  function requestQueue() {
    if (!joiningRef.current || !socket.connected) return;
    window.clearTimeout(retryTimer.current);
    // Leave the old socket's queue before reconnecting. A confirmed wait has no time limit.
    retryTimer.current = window.setTimeout(() => {
      if (joiningRef.current && socket.connected) socket.disconnect();
    }, 5000);
    socket.emit("join_queue", { ...preference.current, games: newGames, canRepeat: true });
  }

  function stopRetry() {
    window.clearTimeout(retryTimer.current);
    window.clearTimeout(deadline.current);
    deadline.current = undefined;
  }

  function syncClock(remainingMs: number, runningSince: number) {
    clockRef.current = { remainingMs, runningSince };
    setClock(clockRef.current);
  }

  function elapsed() {
    const { remainingMs, runningSince } = clockRef.current;
    const used = runningSince ? Date.now() - runningSince : 0;
    return Math.min(CHAT_DURATION, CHAT_DURATION - remainingMs + used);
  }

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
      requestQueue();
    }

    function retryQueue() {
      if (!joiningRef.current && statusRef.current !== "waiting") return;
      changeJoining(true);
      window.clearTimeout(retryTimer.current);
      beginRetryWindow();
      retryTimer.current = window.setTimeout(() => {
        if (joiningRef.current) socket.connect();
      }, 1500);
    }

    function onAgain(offer: Again) {
      if (statusRef.current !== "ended" || joiningRef.current) {
        if (offer.state === "available") socket.emit("chat_again", { id: offer.id, accept: false });
        return;
      }
      if (offer.state === "closed" || offer.state === "expired") consent.current = null;
      setAgain({ ...offer, until: Date.now() + (offer.remainingMs ?? 0) });
    }

    function onDisconnect(reason?: string) {
      consent.current = null;
      setAgain(previous => previous && { ...previous, until: 0, state: "closed" });
      if (joiningRef.current || statusRef.current === "waiting") {
        if (reason !== "io server disconnect") return retryQueue();
        // 서버는 로그인 세션이 종료됐을 때만 대기 중인 연결을 직접 끊는다. 다시 등록하지 않는다.
        stopRetry();
        changeJoining(false);
        changeStatus("home");
        setNotice("로그인 세션이 종료되어 매칭을 취소했어요.");
        setSessionEnded(n => n + 1);
        return;
      }
      // 대화 중에 끊겼을 때만 종료 화면으로 전환한다.
      if (statusRef.current !== "chatting") return;
      setElapsedMs(elapsed());
      changeStatus("ended");
      setNotice("서버 연결이 끊겨 이전 대화를 이어갈 수 없어요.");
    }

    function onWaiting() {
      if (!joiningRef.current) return;
      stopRetry();
      changeJoining(false);
      changeStatus("waiting");
    }

    function onMatched(data: MatchInfo) {
      const expected = data.againId
        ? statusRef.current === "ended" && data.againId === consent.current && !joiningRef.current
        : statusRef.current === "waiting";
      if (!expected) {
        // 취소와 매칭이 겹친 경우: 화면은 그대로 두고 방에서 나간다.
        socket.emit("leave_room");
        // 그 사이 다시 시작을 눌렀다면, 방에 있어서 무시된 요청을 다시 보낸다.
        requestQueue();
        return;
      }
      // 휴대폰 시계가 서버와 다르면 대화가 일찍 끝날 수 있어 받은 시각부터 센다.
      const startedAt = Date.now();
      syncClock(CHAT_DURATION, startedAt);
      setMatch({ ...data, startedAt });
      consent.current = null;
      setAgain(null);
      setLeft(false);
      setTimedOut(false);
      setTopic({ revision: 0, topicIndex: data.topicOffset });
      onTyping(false);
      // Only a mutually accepted continuation may reuse this tab's conversation.
      if (!data.againId) {
        setMessages([]);
        setResults([]);
        draft.current = "";
      }
      setGame({ phase: "idle", revision: 0 });
      changeStatus("chatting");
    }

    function onPartnerOutfit(partnerOutfit: MatchInfo["partnerOutfit"]) {
      if (statusRef.current !== "chatting") return;
      setMatch(previous => ({ ...previous, partnerOutfit }));
    }

    function onPartnerTitle(title: string | null) {
      if (statusRef.current !== "chatting") return;
      setMatch(previous => ({ ...previous, partnerTitle: title ?? undefined }));
    }

    function onNewMessage(message: Message) {
      if (statusRef.current !== "chatting") return;
      if (message.sender === "partner") onTyping(false);
      setMessages((prev) => [...prev, message]);
    }

    function onGame(game: Game, remainingMs: number) {
      if (statusRef.current !== "chatting") return;
      const paused = game.phase === "play" || (game.phase === "invite" && game.invitePaused);
      syncClock(remainingMs, paused ? 0 : Date.now());
      if (game.phase === "play" && game.kind === "balance" && game.advanceInMs !== undefined) {
        game = { ...game, advanceAt: Date.now() + game.advanceInMs };
      }
      if (game.phase === "play" && "turnRemainingMs" in game && game.turnRemainingMs !== undefined) {
        game = { ...game, turnEndsAt: Date.now() + game.turnRemainingMs };
      }
      if (game.phase === "invite" && game.pauseLeftMs !== undefined) {
        game = { ...game, resumeAt: Date.now() + game.pauseLeftMs };
      }
      setGame(game);
    }

    // 만료는 서버에서만 결정한다. 수락 직전의 로컬 타이머가 방을 닫지 않도록 한다.
    function onExpired() {
      if (statusRef.current !== "chatting") return;
      setTimedOut(true);
      setElapsedMs(CHAT_DURATION);
      changeStatus("ended");
    }

    function onPartnerLeft() {
      if (statusRef.current !== "chatting") return;
      setElapsedMs(elapsed());
      changeStatus("ended");
    }

    let timeout: number;
    function onTyping(active: boolean) {
      window.clearTimeout(timeout);
      setTyping(active);
      if (active) timeout = window.setTimeout(() => setTyping(false), 3000);
    }
    // 반응도 메시지처럼 대화창에 쌓는다. 서버에는 저장되지 않는다.
    function onReaction({ sender, index }: Reaction) {
      if (statusRef.current !== "chatting") return;
      // 새 버전이 배포되는 동안에는 목록에 없는 번호가 올 수 있다.
      const text = catalog.reactions[index];
      if (!text) return;
      setMessages(prev => [...prev, { sender, text, sentAt: Date.now(), reaction: true }]);
    }
    function onTopic(topic: Topic) {
      if (statusRef.current === "chatting") {
        setTopic(topic);
      }
    }

    socket.on("game_state", onGame);
    socket.on("typing", onTyping);
    socket.on("reaction", onReaction);
    socket.on("topic_changed", onTopic);
    socket.on("connect", onConnect);
    socket.on("connect_error", retryQueue);
    socket.on("disconnect", onDisconnect);
    socket.on("waiting", onWaiting);
    socket.on("partner_outfit", onPartnerOutfit);
    socket.on("partner_title", onPartnerTitle);
    socket.on("chat_again", onAgain);
    socket.on("matched", onMatched);
    socket.on("new_message", onNewMessage);
    socket.on("room_expired", onExpired);
    socket.on("partner_left", onPartnerLeft);
    // 홈 방문자도 접속 통계에 포함한다. 대기열 재시도와 별개로 유휴 연결만 복구한다.
    socket.connect();
    const presence = window.setInterval(() => {
      if (!socket.connected && !joiningRef.current && statusRef.current !== "waiting") socket.connect();
    }, 15000);

    return () => {
      window.clearInterval(presence);
      stopRetry();
      window.clearTimeout(timeout);
      socket.off("game_state", onGame);
      socket.off("typing", onTyping);
      socket.off("reaction", onReaction);
      socket.off("topic_changed", onTopic);
      socket.off("connect", onConnect);
      socket.off("connect_error", retryQueue);
      socket.off("disconnect", onDisconnect);
      socket.off("waiting", onWaiting);
      socket.off("partner_outfit", onPartnerOutfit);
      socket.off("partner_title", onPartnerTitle);
      socket.off("chat_again", onAgain);
      socket.off("matched", onMatched);
      socket.off("new_message", onNewMessage);
      socket.off("room_expired", onExpired);
      socket.off("partner_left", onPartnerLeft);
      socket.disconnect();
    };
  }, []);

  // "대화 시작"과 "새 상대 찾기"가 함께 쓴다.
  function start(cat: number, title?: string, sessionId?: string, outfit?: string[]) {
    if (joiningRef.current) return;
    if (statusRef.current !== "home" && statusRef.current !== "ended") return;
    dismissAgain();
    preference.current = { cat, title, sessionId, outfit };
    changeJoining(true);
    setNotice("");
    beginRetryWindow();
    if (socket.connected) requestQueue();
    else socket.connect(); // 연결되면 onConnect에서 join_queue를 보낸다.
  }

  function updateOutfit(items: NonNullable<MatchInfo["partnerOutfit"]>) {
    if (!socket.connected || statusRef.current !== "chatting") return;
    preference.current.outfit = items;
    socket.emit("set_outfit", items);
  }

  const updateTitle = useCallback((title?: string) => {
    if (preference.current.title === title) return;
    preference.current.title = title;
    if (socket.connected && (joiningRef.current || statusRef.current === "waiting" || statusRef.current === "chatting")) {
      socket.emit("set_title", title ?? null);
    }
  }, []);

  function cancel() {
    if (statusRef.current !== "waiting" && !joiningRef.current) return;
    stopRetry();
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
    setElapsedMs(elapsed());
    socket.emit("leave_room");
    setLeft(true);
    changeStatus("ended");
  }

  function requestAgain() {
    if (!again || !socket.connected || consent.current || Date.now() >= again.until) return;
    consent.current = again.id;
    socket.emit("chat_again", { id: again.id, accept: true });
  }

  function dismissAgain() {
    consent.current = null;
    if (again && socket.connected) socket.emit("chat_again", { id: again.id, accept: false });
    setAgain(null);
  }

  function goHome() {
    if (statusRef.current !== "ended") return;
    dismissAgain();
    stopRetry();
    setNotice("");
    // 새 상대 찾기를 누른 직후라면 대기열 등록도 취소한다.
    if (joiningRef.current) {
      changeJoining(false);
      if (socket.connected) socket.emit("leave_queue");
      else socket.disconnect();
    }
    changeStatus("home");
  }

  const play = useCallback((action: GameAction) => {
    if (statusRef.current === "chatting" && socket.connected) {
      socket.emit("game_action", { ...action, revision: game.revision });
    }
  }, [game.revision]);

  return {
    status,
    joining,
    notice,
    messages, results, setResults, draft,
    game,
    play,
    ...match,
    elapsedMs,
    clock,
    left, again, requestAgain, dismissAgain,
    timedOut,
    sessionEnded,
    typing,
    topic,
    react: (index: number) => {
      if (statusRef.current === "chatting") socket.volatile.emit("reaction", index);
    },
    changeTopic: () => socket.emit("change_topic", { revision: topic.revision }),
    signalTyping: (active: boolean) => socket.volatile.emit("typing", active),
    updateTitle,
    updateOutfit,
    start,
    cancel,
    send,
    leave,
    goHome,
  };
}
