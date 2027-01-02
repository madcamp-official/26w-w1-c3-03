import { usageFor } from "../usage.mjs";
import { randomInt, randomUUID } from "node:crypto";
import { USER_STATUS } from "../state.mjs";
import { createGameSession } from "../gameSession.mjs";
import { sharedGames } from "../game.mjs";

import { createConversation, names as NICKNAMES } from "../conversation.mjs";
import { createChatClock } from "../chatClock.mjs";
import { activeOutfitSession } from "../outfit.mjs";
import { dayOf } from "../db/dynamodb/model.mjs";

export function createRoom(firstSocket, secondSocket, context, againId) {
  const { state, store } = context;
  // 대기 중이던 고양이를 유지하고 같은 조합일 때만 한쪽을 바꾼다.
  const valid = index => Number.isInteger(index) && index >= 0 && index < NICKNAMES.length;
  const a = firstSocket.data.cat;
  const b = secondSocket.data.cat;
  const firstIndex = valid(a) ? a : randomInt(NICKNAMES.length);
  const secondIndex = valid(b) && b !== firstIndex ? b
    : (firstIndex + randomInt(1, NICKNAMES.length)) % NICKNAMES.length;
  const sockets = [firstSocket, secondSocket];
  // 대기 중이나 재대화 전 로그아웃한 계정의 소품은 새 방에 표시하지 않는다.
  for (const { data } of sockets) {
    if (!data.outfit) continue;
    if (!activeOutfitSession(data, store)) {
      data.outfit = undefined;
      data.outfitSession = undefined;
    }
  }
  const room = {
    id: randomUUID(),
    usage: usageFor(sockets),
    startedAt: Date.now(),
    conversation: createConversation(),
    get expiresAt() { return this.clock.expiresAt; },
    participants: [
      { socketId: firstSocket.id, nickname: NICKNAMES[firstIndex], clientIdHash: firstSocket.data.clientIdHash },
      { socketId: secondSocket.id, nickname: NICKNAMES[secondIndex], clientIdHash: secondSocket.data.clientIdHash },
    ],
  };

  const games = sharedGames(firstSocket.data.games, secondSocket.data.games);
  room.clock = createChatClock(room.startedAt, () => finishRoom(room, context));
  room.game = createGameSession(room.clock, (view, remainingMs) => {
    room.usage.game(view(0));
    room.participants.forEach(({ socketId }, index) => {
      context.io.to(socketId).emit("game_state", view(index), remainingMs);
    });
  }, games, game => {
    const counted = store.countGame({ day: dayOf(Date.now()), mode: "duel", game });
    if (store.driver === "dynamodb") store.track(counted);
  });
  state.rooms.set(room.id, room);
  for (const [index, socket] of sockets.entries()) {
    const user = state.users.get(socket.id);
    user.status = USER_STATUS.CHATTING;
    user.roomId = room.id;
    socket.data.cat = index === 0 ? firstIndex : secondIndex;
    socket.join(room.id);
  }

  // 방과 두 참여자는 하나의 트랜잭션으로 저장한다. 실패해도 실시간 방은 유지한다.
  if (store.driver === "dynamodb") {
    room.persistence = store.track(store.saveRoom(room).then(record => { room.databaseRecord = record; }));
  } else room.databaseRecord = store.saveRoom(room);

  // 양쪽 상태를 먼저 확정한 뒤 각자 기준의 별명을 전달한다.
  sockets.forEach((socket, index) => {
    socket.emit("matched", {
      againId,
      startedAt: room.startedAt,
      topicOffset: room.conversation.topicOffset,
      myNickname: room.participants[index].nickname,
      partnerTitle: sockets[1 - index].data.title,
      partnerOutfit: sockets[1 - index].data.outfit,
      partnerNickname: room.participants[1 - index].nickname,
      ...(games.length > 0 && { games }),
    });
  });
}

// 명시적인 퇴장과 연결 해제가 공유한다. 중복 호출 시 아무 작업도 하지 않는다.
export function closeRoom(socket, context) {
  const { state } = context;
  const user = state.users.get(socket.id);
  const room = state.rooms.get(user?.roomId);
  if (!room?.participants.some((member) => member.socketId === socket.id)) return;

  finishRoom(room, context, socket.id);
}

function finishRoom(room, context, leavingId) {
  const { io, state, store } = context;
  if (!state.rooms.has(room.id)) return;
  room.game.stop();
  room.clock.stop();
  const now = Date.now();
  const expired = !leavingId || now >= room.expiresAt;
  const endedAt = expired ? room.expiresAt : Math.max(room.startedAt, now);
  if (store.driver === "dynamodb") {
    room.persistence = store.track(room.persistence.then(() => store.endRoom(room, endedAt, expired ? "EXPIRED" : "CLOSED")));
  } else store.endRoom(room, endedAt);
  if (store.saveUsage) {
    const saved = store.saveUsage(room.usage.finish(endedAt - room.startedAt));
    if (store.driver === "dynamodb") store.track(saved);
  }
  state.rooms.delete(room.id);
  for (const member of room.participants) {
    const memberUser = state.users.get(member.socketId);
    if (memberUser?.roomId === room.id) {
      memberUser.status = USER_STATUS.IDLE;
      memberUser.roomId = null;
    }
    io.sockets.sockets.get(member.socketId)?.leave(room.id);
  }

  // 시간 만료 시에는 두 참여자에게 같은 종료 시각을 알린다.
  for (const member of room.participants) {
    const client = io.sockets.sockets.get(member.socketId);
    if (expired) client?.emit("room_expired", room.expiresAt);
    else if (member.socketId !== leavingId) client?.emit("partner_left");
  }

  const clients = room.participants.map(p => io.sockets.sockets.get(p.socketId));
  if (!state.draining && clients.every(c => c?.connected && c.data.canRepeat)) {
    offerAgain(clients, context);
  }
}

// 이전 방이나 대기열을 보관하지 않고 두 연결에만 같은 제안을 둔다.
const AGAIN_MS = 30_000;
function offerAgain(clients, context) {
  const id = randomUUID();
  const until = Date.now() + AGAIN_MS;
  let requestedBy;
  const timer = setTimeout(() => clear("expired"), AGAIN_MS);
  timer.unref();
  function clear(reason) {
    clearTimeout(timer);
    for (const client of clients) {
      if (client.data.again?.id !== id) continue;
      delete client.data.again;
      if (reason) client.emit("chat_again", { id, state: reason });
    }
  }
  function publish() {
    for (const client of clients) {
      client.emit("chat_again", {
        id, remainingMs: Math.max(0, until - Date.now()),
        state: !requestedBy ? "available" : client === requestedBy ? "sent" : "received",
      });
    }
  }
  function reply(client, accept) {
    if (!accept || context.state.draining || !clients.every(c =>
      c.connected && c.data.again?.id === id && context.state.users.get(c.id)?.status === USER_STATUS.IDLE
    )) return clear("closed");
    if (Date.now() >= until) return clear("expired");
    if (requestedBy === client) return;
    if (!requestedBy) {
      requestedBy = client;
      return publish();
    }
    clear();
    createRoom(clients[0], clients[1], context, id);
  }
  for (const client of clients) client.data.again = { id, reply, clear };
  publish();
}
