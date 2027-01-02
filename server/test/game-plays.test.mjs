import assert from "node:assert/strict";
import { test } from "node:test";
import catalog from "../catalog.json" with { type: "json" };
import { createDynamoClient } from "../db/dynamodb/client.mjs";
import { createGamePlays } from "../db/dynamodb/gamePlays.mjs";
import { dayOf } from "../db/dynamodb/model.mjs";
import { createSplitGamePlays } from "../db/dynamodb/split-game-plays.mjs";
import { gamePlayRepository } from "../db/gamePlays.mjs";
import { createChatStore } from "../db/store.mjs";
import { recentGamePlays } from "../gamePlays.mjs";
import { playedGames } from "../games/playedGames.mjs";
import { connectClient, dispatch, matchPair, startServer } from "./helpers.mjs";

const rows = list => list.map(({ day, mode, game, plays }) => [day, mode, game, plays]).sort();
const today = () => dayOf(Date.now());
const add = (app, body, type = "application/json") => fetch(app.url + "/api/auth/plays", {
  method: "POST", headers: { "Content-Type": type }, body: JSON.stringify(body) });

test("대전 게임은 초대를 수락할 때마다 한 판씩 센다", async t => {
  const app = await startServer(t);
  const list = () => rows(gamePlayRepository(app.store.database).list([today()]));
  const [a, b] = await Promise.all([connectClient(t, app.url), connectClient(t, app.url)]);
  await matchPair(app, a, b);
  const act = (client, revision, action, kind) => dispatch(app, client, "game_action", { revision, action, kind });
  await act(a, 0, "invite", "tic");
  await act(a, 1, "accept"); // 초대한 사람은 수락할 수 없다.
  await act(b, 1, "cancel");
  assert.deepEqual(list(), []);
  await act(a, 2, "invite", "tic");
  await act(b, 3, "accept");
  await act(b, 3, "accept"); // 같은 수락이 다시 와도 한 판이다.
  assert.deepEqual(list(), [[today(), "duel", "tic", 1]]);
  await act(a, 4, "resign");
  await act(b, 5, "invite", "tic");
  await act(a, 6, "accept");
  await act(a, 7, "resign");
  await act(a, 8, "invite", "gomoku");
  await act(b, 9, "accept");
  assert.deepEqual(list(), [[today(), "duel", "gomoku", 1], [today(), "duel", "tic", 2]]);
});

test("집계를 저장하지 못해도 게임은 시작된다", async t => {
  const app = await startServer(t, { logger: { error() {} } });
  app.store.database.exec("DROP TABLE game_plays");
  const [a, b] = await Promise.all([connectClient(t, app.url), connectClient(t, app.url)]);
  await matchPair(app, a, b);
  await dispatch(app, a, "game_action", { revision: 0, action: "invite", kind: "tic" });
  await dispatch(app, b, "game_action", { revision: 1, action: "accept" });
  assert.equal([...app.state.rooms.values()][0].game.view(0).phase, "play");
  assert.equal((await add(app, { game: "tic" })).status, 503);
});

test("솔로 게임은 로그인 없이 알릴 수 있고, 혼자 할 수 없는 게임이나 대전으로는 셀 수 없다", async t => {
  const app = await startServer(t);
  for (const game of ["yacht", "yacht", "word"]) {
    const response = await add(app, { game, mode: "duel" });
    assert.deepEqual([response.status, await response.json()], [200, { ok: true }]);
    assert.equal(response.headers.get("set-cookie"), null);
  }
  for (const body of [{ game: "wheel" }, { game: "chess" }, { game: ["tic"] }, {}, null]) assert.equal((await add(app, body)).status, 400);
  assert.equal((await add(app, { game: "tic" }, "text/plain")).status, 415);
  assert.equal((await fetch(app.url + "/api/auth/plays")).status, 405);
  assert.deepEqual(rows(gamePlayRepository(app.store.database).list([today()])), [[today(), "solo", "word", 1], [today(), "solo", "yacht", 2]]);
});

test("한 주소에서 1분에 120번까지만 센다", async t => {
  const app = await startServer(t);
  const statuses = await Promise.all(Array.from({ length: 121 }, () => add(app, { game: "tic" }).then(response => response.status)));
  assert.deepEqual([statuses.filter(status => status === 200).length, statuses.filter(status => status === 429).length], [120, 1]);
});

test("관리자 통계는 조회 기간의 판 수를 보내고 15초 동안 다시 쓴다", async t => {
  const store = createChatStore({ databasePath: ":memory:" });
  t.after(() => store.close());
  const db = store.database, now = Date.parse("2027-01-10T23:59:50+09:00");
  const count = (day, mode, game) => gamePlayRepository(db).count({ day, mode, game });
  count("2027-01-10", "duel", "tic"); count("2027-01-04", "solo", "tic"); count("2027-01-03", "solo", "tic");
  const week = [["2027-01-04", "solo", "tic", 1], ["2027-01-10", "duel", "tic", 1]];
  assert.deepEqual(rows(await recentGamePlays(db, now, 7)), week);
  assert.equal((await recentGamePlays(db, now, 14)).length, 3);
  count("2027-01-10", "duel", "tic");
  assert.deepEqual(rows(await recentGamePlays(db, now + 5000, 7)), week);
  // 자정이 지나면 바로 새 기간으로 바뀐다.
  assert.deepEqual(rows(await recentGamePlays(db, now + 10000, 7)), [["2027-01-10", "duel", "tic", 2]]);
});

test("세는 게임 목록이 서버의 대전 게임과 같다", () => {
  assert.deepEqual([...playedGames.duel].sort(), Object.keys(catalog.turnSeconds).filter(kind => kind !== "profileSetup").sort());
  assert.ok(playedGames.solo.every(game => playedGames.duel.includes(game)));
});

// AWS 없이 횟수 증가와 조회만 흉내 내는 가짜 클라이언트.
function fakeClient(keys) {
  const items = new Map(), id = key => keys.map(name => key[name]).join("|");
  return { async send({ input }) {
    await new Promise(resolve => setImmediate(resolve));
    if (input.RequestItems) return { Responses: { "fake-dev": input.RequestItems["fake-dev"].Keys.flatMap(key => items.get(id(key)) ?? []) } };
    if (input.KeyConditionExpression) return { Items: [...items.values()].filter(({ day }) => day === input.ExpressionAttributeValues[":day"]) };
    assert.equal(input.ConditionExpression, undefined);
    const [, sets, name, value] = input.UpdateExpression.match(/^SET (.+) ADD (\S+) (\S+)$/);
    const names = input.ExpressionAttributeNames, values = input.ExpressionAttributeValues;
    const item = items.get(id(input.Key)) ?? { ...input.Key };
    for (const pair of sets.split(",")) { const [field, from] = pair.split("=").map(part => part.trim()); item[names[field] ?? field] = values[from]; }
    item[names[name]] = (item[names[name]] ?? 0) + values[value];
    items.set(id(input.Key), item);
    return {};
  } };
}
const stores = {
  SQLite(t) { const store = createChatStore({ databasePath: ":memory:" }); t.after(() => store.close()); return gamePlayRepository(store.database); },
  DynamoDB: () => createGamePlays(createDynamoClient({ tableName: "fake-dev", region: "ap-southeast-2", client: fakeClient(["PK", "SK"]), rawClient: { destroy() {} } })),
  "분리 DynamoDB": () => createSplitGamePlays(fakeClient(["day", "mode_game"]), { playsTable: "plays" }),
};
for (const [name, create] of Object.entries(stores)) test(name + " 저장소: 날짜, 방식, 게임마다 따로 센다", async t => {
  const plays = create(t);
  for (const [day, mode, game] of [["2027-01-10", "duel", "tic"], ["2027-01-10", "duel", "tic"], ["2027-01-10", "solo", "tic"],
    ["2027-01-10", "duel", "yacht"], ["2027-01-11", "duel", "tic"], ["2027-01-12", "solo", "word"]]) await plays.count({ day, mode, game });
  assert.deepEqual(rows(await plays.list(["2027-01-10", "2027-01-11"])), [["2027-01-10", "duel", "tic", 2], ["2027-01-10", "duel", "yacht", 1],
    ["2027-01-10", "solo", "tic", 1], ["2027-01-11", "duel", "tic", 1]]);
  assert.deepEqual(await plays.list(["2027-01-09"]), []);
});
