// A의 서버가 완성되기 전까지 화면을 개발할 때 쓰는 가짜 서버.
// 혼자 접속해도 1초 뒤 매칭되고, 보낸 말에 자동으로 답한다.
// 채팅에서 "/leave"를 보내면 상대가 나간 상황을 확인할 수 있다.
import { Server } from "socket.io";

const PORT = Number(process.env.PORT) || 3000;
const MATCH_DELAY = 1000;
const REPLY_DELAY = 800;
const MAX_MESSAGE_LENGTH = 500;

const io = new Server(PORT);

io.on("connection", (socket) => {
  let state = "idle"; // "idle" | "waiting" | "chatting"
  let timers = [];
  let matchIndex = 0;

  const later = (fn, delay) => timers.push(setTimeout(fn, delay));

  // 예약된 매칭과 답장을 모두 취소해야 다음 방에 섞이지 않는다.
  const reset = () => {
    timers.forEach(clearTimeout);
    timers = [];
    state = "idle";
  };

  socket.on("join_queue", () => {
    if (state !== "idle") return;
    state = "waiting";
    socket.emit("waiting");
    later(() => {
      state = "chatting";
      socket.emit("matched", {
        myNickname: "치즈",
        partnerNickname: ["까망", "모카", "두부"][matchIndex++ % 3],
      });
    }, MATCH_DELAY);
  });

  socket.on("leave_queue", () => {
    if (state === "waiting") reset();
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
    later(() => {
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
