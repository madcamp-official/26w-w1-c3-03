import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { startServer, connectClient, dispatch, flushClients, recordEvents } from "./helpers.mjs";

async function setup(t, expire = false) {
  const app = await startServer(t);
  const [a, b, c] = await Promise.all(Array.from({ length: 3 }, () => connectClient(t, app.url)));
  const calls = [a, b, c].map(client => recordEvents(client, "chat_again"));
  const matches = [a, b, c].map(client => recordEvents(client, "matched"));
  const flush = () => flushClients(app, a, b, c);
  let end;
  const schedule = globalThis.setTimeout;
  const timer = t.mock.method(globalThis, "setTimeout", (fn, delay, ...args) => {
    if (delay === 120000) end = fn;
    return schedule(fn, delay, ...args);
  });
  for (const client of [a, b]) await dispatch(app, client, "join_queue", { cat: 2, canRepeat: true });
  timer.mock.restore();
  const [room] = app.state.rooms.values();
  if (expire) end();
  else await dispatch(app, a, "leave_room");
  await flush();
  const id = calls[0][0].id;
  assert.equal(calls[1][0].id, id);
  assert.equal(calls[0][0].state, "available");
  const reply = (client, accept = true) => dispatch(app, client, "chat_again", { id, accept });
  return { app, a, b, c, calls, matches, room, reply, flush, id };
}

for (const expire of [true, false]) {
  test((expire ? "시간 만료" : "직접 종료") + " 후 두 당사자가 동의해야 같은 별명의 새 방이 하나 열린다", async t => {
    const { app, a, b, c, calls, matches, room, reply, flush, id } = await setup(t, expire);
    await dispatch(app, c, "join_queue");
    await reply(a);
    await reply(a);
    await reply(c);
    await flush();
    assert.deepEqual(calls.map(list => list.map(e => e.state)), [["available", "sent"], ["available", "received"], []]);
    assert.equal(app.state.rooms.size, 0);
    await reply(b);
    await reply(b);
    await flush();
    assert.equal(app.state.rooms.size, 1);
    const [fresh] = app.state.rooms.values();
    assert.notEqual(fresh.id, room.id);
    assert.equal(fresh.expiresAt - fresh.startedAt, 120000);
    assert.equal(fresh.game.view(0).phase, "idle");
    assert.deepEqual(matches.map(m => m.length), [2, 2, 0]);
    for (const [first, next] of matches.slice(0, 2)) {
      assert.equal(next.againId, id);
      assert.equal(first.myNickname, next.myNickname);
      assert.equal(first.partnerNickname, next.partnerNickname);
    }
    const message = once(a, "new_message");
    await dispatch(app, b, "send_message", { text: "다시 만나서 반가워" });
    assert.equal((await message)[0].sender, "partner");
    await dispatch(app, b, "leave_room");
    await reply(a);
    await reply(b);
    await flush();
    assert.equal(calls[0].at(-1).state, "available");
    assert.notEqual(calls[0].at(-1).id, id);
    assert.equal(app.state.rooms.size, 0);
  });
}

for (const action of ["cancel", "decline", "queue", "disconnect", "timeout", "drain"]) {
  test("같은 상대 재연결 중단: " + action, async t => {
    const { app, a, b, calls, reply } = await setup(t);
    await reply(a);
    if (action === "cancel") await reply(a, false);
    if (action === "decline") await reply(b, false);
    if (action === "queue") await dispatch(app, b, "join_queue");
    if (action === "disconnect") {
      const closed = once(app.io.sockets.sockets.get(b.id), "disconnect");
      b.disconnect();
      await closed;
    } else {
      if (action === "drain") app.state.draining = true;
      if (action === "timeout") {
        const late = Date.now() + 30001;
        t.mock.method(Date, "now", () => late);
      }
      await reply(b);
    }
    await reply(a);
    await flushClients(app, a);
    assert.equal(calls[0].at(-1).state, action === "timeout" ? "expired" : "closed");
    assert.equal(app.state.rooms.size, 0);
    assert.equal(app.io.sockets.sockets.get(a.id).data.again, undefined);
  });
}
