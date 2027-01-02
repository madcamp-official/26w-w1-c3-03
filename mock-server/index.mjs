// A의 서버가 완성되기 전까지 화면을 개발할 때 쓰는 가짜 서버.
// 혼자 접속해도 1초 뒤 매칭되고, 보낸 말에 자동으로 답한다.
// 채팅에서 "/leave"를 보내면 상대가 나간 상황을 확인할 수 있다.
import { Server } from "socket.io";
import { createServer } from "node:http";
import { withAuth } from "../server/auth.mjs";
import { assignClientIdentity } from "../server/identity.mjs";
import { createChatStore } from "../server/db/store.mjs";
import { createGameSession } from "../server/gameSession.mjs";
import { sharedGames } from "../server/game.mjs";
import { toJamo } from "../server/games/jamo.mjs";
import { words } from "../server/games/words.mjs";

import catalog from "../server/catalog.json" with { type: "json" };
import { createConversation, names } from "../server/conversation.mjs";
import { createChatClock } from "../server/chatClock.mjs";

const PORT = Number(process.env.PORT) || 3000;
const MATCH_DELAY = 1000;
const REPLY_DELAY = 800;
const GUESS_DELAY = 5000;
const MAX_MESSAGE_LENGTH = 500;

const store = createChatStore({ databasePath: process.env.DB_PATH });
const http = createServer(withAuth(store.database, (_, res) => res.writeHead(404).end(), () => {
  const sockets = Array.from(io.sockets.sockets.values());
  const games = {};
  const rooms = sockets.filter(s => s.data.status === "chatting");
  for (const s of rooms) {
    const game = s.data.game.view(0);
    if (game.phase === "play") games[game.kind] = (games[game.kind] ?? 0) + 1;
  }
  const waiting = sockets.filter(s => s.data.status === "waiting");
  return {
    online: new Set(sockets.map(s => s.data.clientIdHash)).size,
    waiting: waiting.length, rooms: rooms.length, games, mock: true,
    queuedAt: waiting.length ? Math.min(...waiting.map(s => s.data.queuedAt)) : null,
    oldestRoom: rooms.length ? Math.min(...rooms.map(s => s.data.startedAt)) : null,
  };
}));
http.on("close", () => store.close());
const io = new Server(http);
io.use(assignClientIdentity);
http.listen(PORT);

io.on("connection", (socket) => {
  let state = "idle"; // "idle" | "waiting" | "chatting"
  let timers = [];
  let conversation;
  let game;
  let clock;
  let matchIndex = Math.floor(Math.random() * names.length);

  const later = (fn, delay) => timers.push(setTimeout(fn, delay));

  // 예약된 매칭과 답장을 모두 취소해야 다음 방에 섞이지 않는다.
  const reset = () => {
    game?.stop();
    clock?.stop();
    timers.forEach(clearTimeout);
    timers = [];
    state = socket.data.status = "idle";
  };

  socket.on("join_queue", preference => {
    if (state !== "idle") return;
    state = socket.data.status = "waiting";
    socket.data.queuedAt = Date.now();
    socket.emit("waiting");
    later(() => {
      state = socket.data.status = "chatting";
      conversation = createConversation();
      const mine = names[preference?.cat] ?? names[0];
      if (names[matchIndex % names.length] === mine) matchIndex++;
      const startedAt = Date.now();
      socket.data.startedAt = startedAt;
      clock = createChatClock(startedAt, () => {
        reset();
        socket.emit("room_expired", clock.expiresAt);
      });
      const games = sharedGames(preference?.games);
      game = createGameSession(clock, (view, ms) => socket.emit("game_state", view(0), ms), games);
      socket.data.game = game;
      socket.emit("matched", {
        startedAt,
        topicOffset: conversation.topicOffset,
        myNickname: mine,
        partnerNickname: names[matchIndex++ % names.length],
        ...(games.length > 0 && { games }),
      });
    }, MATCH_DELAY);
  });

  socket.on("leave_queue", () => {
    if (state === "waiting") reset();
  });

  function play(player, request) {
    const now = Date.now();
    if (state !== "chatting" || now >= clock.expiresAt || !game.update(player, request)) return false;
    return true;
  }

  // 상대 맞추기에서 쓰는 가짜 상대의 정답과 추측
  const any = list => list[Math.floor(Math.random() * list.length)];
  const randomProfile = () => ({
    gender: any("남여"), class: any("123"), mbti: ["EI", "NS", "FT", "JP"].map(any).join(""), name: any(["김수달", "이고양", "박너구리"]),
  });

  // 가짜 상대는 한 판이 끝날 때까지 아무 답이나 낸다.
  function keepGuessing(match) {
    later(() => {
      const view = game.view(1);
      if (view.phase !== "play" || view.match !== match) return;
      if (view.kind === "profile") {
        const request = view.stage === "setup" ? { action: "answers", answers: randomProfile() }
          : { action: "guess", text: randomProfile()[view.item] };
        // 준비를 마쳤거나 차례가 아니면 서버 규칙이 거부한다.
        play(1, { revision: view.revision, ...request });
        return keepGuessing(match);
      }
      if (view.kind === "darts") {
        // 차례가 아니면 서버 규칙이 거부한다.
        play(1, { revision: view.revision, action: "throw", vx: Math.random() - .5, vy: 2 + Math.random() * 2 });
        return keepGuessing(match);
      }
      if (view.kind === "yacht") {
        const own = view.scores[1];
        play(1, { revision: view.revision, ...(view.rolls ? { action: "score", category: own.indexOf(null) } : { action: "roll" }) });
        return keepGuessing(match);
      }
      const text = view.kind === "word" ? toJamo(words[Math.floor(Math.random() * words.length)])
        : [..."123456789"].sort(() => Math.random() - .5).slice(0, 3).join("");
      play(1, { revision: view.revision, action: "guess", text });
      keepGuessing(match);
    }, GUESS_DELAY);
  }

  socket.on("game_action", request => {
    if (!play(0, request)) return;
    const { kind, phase, turn, revision, board, myPick, match } = game.view(1);
    if (kind === "wheel" && phase === "play") {
      later(() => play(1, { revision, action: "submitMenus", items: ["돈가스", "김밥", "초밥"] }), REPLY_DELAY);
      return;
    }
    if (kind === "balance" && phase === "play") {
      if (myPick === null) later(() => {
        play(1, { revision, action: "pick", at: Math.round(Math.random()) });
      }, REPLY_DELAY);
      return;
    }
    if (match !== undefined && phase === "play") return;
    if (phase !== "invite" && !(phase === "play" && turn === 2)) return;
    later(() => {
      const at = board?.findIndex(cell => !cell);
      play(1, { revision, action: phase === "invite" ? "accept" : "move", at });
      const started = game.view(1).match;
      if (phase === "invite" && started !== undefined) keepGuessing(started);
    }, REPLY_DELAY);
  });

  socket.on("reaction", index => {
    if (state !== "chatting" || !["play", "over"].includes(game.view(0).phase)) return;
    if (!Number.isInteger(index) || index < 0 || index >= catalog.reactions.length) return;
    socket.emit("reaction", { sender: "me", index });
    later(() => socket.emit("reaction", {
      sender: "partner", index: Math.floor(Math.random() * catalog.reactions.length),
    }), REPLY_DELAY);
  });

  socket.on("change_topic", request => {
    if (state !== "chatting") return;
    const topic = conversation.change(request);
    if (topic) socket.emit("topic_changed", topic);
  });

  socket.on("send_message", (data) => {
    if (state !== "chatting" || typeof data?.text !== "string") return;
    const text = data.text.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!text) return;

    if (text === "/leave") {
      reset();
      socket.emit("partner_left");
      return;
    }

    socket.emit("new_message", { sender: "me", text, sentAt: Date.now() });
    socket.emit("typing", true);
    later(() => {
      socket.emit("typing", false);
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
