// A의 서버가 완성되기 전까지 화면을 개발할 때 쓰는 가짜 서버.
// 혼자 접속해도 1초 뒤 매칭되고, 보낸 말에 자동으로 답한다.
// 채팅에서 "/leave"를 보내면 상대가 나간 상황을 확인할 수 있다.
import { Server } from "socket.io";

import { CHAT_MS, createConversation, names } from "../server/conversation.mjs";
import { createGame } from "../server/game.mjs";

const PORT = Number(process.env.PORT) || 3000;
const MATCH_DELAY = 1000;
const REPLY_DELAY = 800;
const MAX_MESSAGE_LENGTH = 500;

const io = new Server(PORT);

io.on("connection", (socket) => {
  let state = "idle"; // "idle" | "waiting" | "chatting"
  let timers = [];
  let conversation;
  let game;
  let expiry = {}; // 대화 종료 예약 { timer, at, pausedAt }
  let matchIndex = Math.floor(Math.random() * names.length);

  const later = (fn, delay) => timers.push(setTimeout(fn, delay));

  // 예약된 매칭과 답장을 모두 취소해야 다음 방에 섞이지 않는다.
  const reset = () => {
    timers.forEach(clearTimeout);
    timers = [];
    clearTimeout(expiry.timer);
    state = "idle";
  };

  const scheduleExpiry = (at) => {
    expiry = { at, pausedAt: null, timer: setTimeout(() => {
      reset();
      socket.emit("room_expired", at);
    }, at - Date.now()) };
  };

  // 실제 서버처럼 게임이 열려 있는 동안 대화 시간을 멈춘다.
  const syncExpiry = () => {
    if (game.isOpen() && expiry.pausedAt === null) {
      clearTimeout(expiry.timer);
      expiry.pausedAt = Date.now();
    } else if (!game.isOpen() && expiry.pausedAt !== null) {
      scheduleExpiry(expiry.at + Date.now() - expiry.pausedAt);
    }
  };

  socket.on("join_queue", preference => {
    if (state !== "idle") return;
    state = "waiting";
    socket.emit("waiting");
    later(() => {
      state = "chatting";
      conversation = createConversation();
      game = createGame(["me", "partner"]);
      const mine = names[preference?.cat] ?? names[0];
      if (names[matchIndex % names.length] === mine) matchIndex++;
      const startedAt = Date.now();
      scheduleExpiry(startedAt + CHAT_MS);
      socket.emit("matched", {
        startedAt,
        myNickname: mine,
        partnerNickname: names[matchIndex++ % names.length],
      });
    }, MATCH_DELAY);
  });

  socket.on("leave_queue", () => {
    if (state === "waiting") reset();
  });

  socket.on("change_topic", request => {
    if (state !== "chatting") return;
    const topic = conversation.change(request);
    if (topic) socket.emit("topic_changed", topic);
  });

  // 미니게임의 가짜 상대는 규칙에 맞는 수를 아무거나 고른다.
  const sendGame = () => {
    socket.emit("game_state", game.view("me"));
    const view = game.view("partner");
    if (!view || view.finished) return;
    const moves = view.type === "balance"
      ? (view.myPick === null ? [0, 1] : [])
      : (view.myTurn ? [...view.board.keys()].filter(i => view.board[i] === null) : []);
    if (!moves.length) return;
    const value = moves[Math.floor(Math.random() * moves.length)];
    later(() => {
      if (game.move("partner", { id: view.id, value })) sendGame();
    }, REPLY_DELAY);
  };
  for (const [event, action] of [
    ["start_game", "start"], ["game_move", "move"], ["next_game", "next"], ["close_game", "close"],
  ]) {
    socket.on(event, request => {
      if (state !== "chatting" || !game[action]("me", request)) return;
      syncExpiry();
      sendGame();
    });
  }

  socket.on("send_message", (data) => {
    if (state !== "chatting" || typeof data?.text !== "string") return;
    const text = data.text.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!text) return;

    if (text === "/leave") {
      reset();
      socket.emit("partner_left");
      return;
    }

    conversation.message("me", text);
    socket.emit("new_message", { sender: "me", text, sentAt: Date.now() });
    socket.emit("typing", true);
    later(() => {
      socket.emit("typing", false);
      conversation.message("partner", "reply");
      socket.emit("new_message", {
        sender: "partner",
        text: `"${text}"라고 했군요!`.slice(0, MAX_MESSAGE_LENGTH),
        sentAt: Date.now(),
      });
    }, REPLY_DELAY);
  });

  socket.on("leave_room", () => {
    if (state === "chatting") reset();
  });

  socket.on("disconnect", reset);
});

console.log(`mock-server: http://localhost:${PORT}`);
