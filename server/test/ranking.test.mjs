import assert from "node:assert/strict";
import { test } from "node:test";
import { createDynamoClient } from "../db/dynamodb/client.mjs";
import { createRanking } from "../db/dynamodb/ranking.mjs";
import { createSplitRanking } from "../db/dynamodb/split-ranking.mjs";
import { rankingRepository } from "../db/ranking.mjs";
import { createChatStore } from "../db/store.mjs";
import { rankingName, scoreOf } from "../games/rankingRules.mjs";
import { startServer } from "./helpers.mjs";

const darts = (...scores) => [...scores, ...Array(9 - scores.length).fill(0)];
const best = [5, 10, 15, 20, 25, 30, 30, 30, 30, 15, 30, 50];

async function setup(t) {
  const app = await startServer(t);
  const url = app.url + "/api/auth/";
  // 쿠키를 모아 두는 브라우저 하나
  function browser() {
    const jar = new Map();
    const call = async (path, body) => {
      const response = await fetch(url + path, { method: body ? "POST" : "GET", body: body && JSON.stringify(body),
        headers: { cookie: [...jar].map(pair => pair.join("=")).join("; "), ...(body && { "Content-Type": "application/json" }) } });
      for (const line of response.headers.getSetCookie()) { const [name, value] = line.split(";")[0].split("="); jar.set(name, value); }
      return { status: response.status, body: await response.json() };
    };
    return { jar, login: username => call("login", { username, password: "test-password" }), logout: () => call("logout", {}),
      list: (game = "darts") => call("ranking?game=" + game),
      add: (scores, name, game = "darts") => call("ranking", { game, scores, name }) };
  }
  const signup = username => fetch(url + "signup", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: "test-password" }) });
  return { app, browser, signup };
}
const brief = ({ body }) => body.ranking.map(({ rank, name, score, member, mine }) => [rank, name, score, member, !!mine]);

test("손님은 정한 이름으로, 로그인하면 아이디로 높은 점수부터 오른다", async t => {
  const { browser, signup } = await setup(t);
  await signup("Dart_Cat");
  const [guest, member] = [browser(), browser()];
  await guest.list();
  const first = await guest.add(darts(50, 50), "  졸린   냥이 ");
  assert.equal(first.status, 200);
  assert.deepEqual([first.body.result.rank, first.body.result.name, first.body.result.saved], [1, "졸린 냥이", true]);
  await member.login("dart_cat");
  assert.equal((await member.list()).body.username, "Dart_Cat");
  await member.add(darts(50, 50, 50));
  assert.deepEqual(brief(await guest.list()), [[1, "Dart_Cat", 150, true, false], [2, "졸린 냥이", 100, false, true]]);
  assert.deepEqual(brief(await member.list()), [[1, "Dart_Cat", 150, true, true], [2, "졸린 냥이", 100, false, false]]);
  // 게임마다 랭킹이 따로 있다.
  assert.deepEqual(brief(await guest.list("yacht")), []);
  assert.equal((await guest.add(best, "졸린 냥이", "yacht")).body.result.score, 325);
  // 손님이 남의 아이디를 이름으로 써도 회원으로 보이지 않는다.
  await guest.add(darts(5), "Dart_Cat");
  assert.deepEqual(brief(await member.list()).at(-1), [3, "Dart_Cat", 5, false, false]);
});

test("더 높은 점수만 남기고 한 기기에서 이름마다 따로 올린다", async t => {
  const { browser } = await setup(t);
  const [one, two] = [browser(), browser()];
  await one.list(); await two.list();
  await one.add(darts(50, 30), "치즈");
  const lower = (await one.add(darts(30), "치즈")).body.result;
  assert.deepEqual([lower.score, lower.saved], [80, false]);
  await one.add(darts(50, 50), "치즈");
  await one.add(darts(20), "고등어");
  await two.add(darts(30), "치즈"); // 다른 사람이 같은 이름을 쓸 수 있다.
  assert.deepEqual(brief(await one.list()), [[1, "치즈", 100, false, true], [2, "치즈", 30, false, false], [3, "고등어", 20, false, true]]);
});

test("숫자야구와 단어 맞추기는 걸린 시간이 짧은 순서로 오르고 잘못된 시간은 받지 않는다", async t => {
  const { browser, signup } = await setup(t);
  await signup("Dart_Cat");
  const [guest, member] = [browser(), browser()];
  await guest.list("baseball");
  await member.login("Dart_Cat");
  await guest.add([12345], "치즈", "baseball");
  const first = (await member.add([20000], undefined, "baseball")).body.result;
  assert.deepEqual([first.rank, first.score, first.saved], [2, 20000, true]);
  const faster = (await member.add([8000], undefined, "baseball")).body.result;
  assert.deepEqual([faster.rank, faster.score, faster.saved], [1, 8000, true]);
  const slower = (await member.add([9000], undefined, "baseball")).body.result;
  assert.deepEqual([slower.rank, slower.score, slower.saved], [1, 8000, false]);
  assert.deepEqual(brief(await guest.list("baseball")), [[1, "Dart_Cat", 8000, true, false], [2, "치즈", 12345, false, true]]);
  assert.deepEqual(brief(await guest.list("word")), []);
  for (const scores of [[0], [-1], [1.5], [], ["1"], [1, 2], 8000, null]) assert.equal((await guest.add(scores, "치즈", "word")).status, 400);
  assert.equal((await guest.list("word")).body.total, 0);
});

test("로그인 상태가 화면과 다르거나 이름과 점수가 잘못되면 등록하지 않는다", async t => {
  const { browser, signup } = await setup(t);
  await signup("Dart_Cat");
  const user = browser();
  assert.equal((await user.add(darts(50), "치즈")).status, 400); // 쿠키가 없다.
  await user.list();
  assert.equal((await user.add(darts(50))).status, 409);
  for (const name of ["", "   ", "가".repeat(13), "\u3164", "치\u200b즈", "<b>", 7]) assert.equal((await user.add(darts(50), name)).status, 400);
  for (const scores of [darts(), darts(45), [50], [...darts(50), 50], 450, null]) assert.equal((await user.add(scores, "치즈")).status, 400);
  assert.equal((await user.list("tic")).status, 400);
  await user.login("Dart_Cat");
  assert.equal((await user.add(darts(50), "치즈")).status, 409);
  assert.equal((await user.list()).body.total, 0);
});

test("관리자는 등록할 수 없고, 관리자가 된 회원의 기록은 빠진다", async t => {
  const { app, browser, signup } = await setup(t);
  await signup("Boss_Cat");
  const [boss, guest] = [browser(), browser()];
  await boss.login("Boss_Cat");
  await boss.add(darts(50, 50));
  app.store.database.prepare("INSERT INTO administrators VALUES(?)").run("Boss_Cat");
  await guest.list();
  const { result } = (await guest.add(darts(5), "치즈")).body;
  assert.equal(result.rank, 1);
  assert.equal((await boss.list()).body.admin, true);
  assert.equal((await boss.add(darts(50))).status, 403);
});

test("100등까지 보내고 그 밖의 내 기록도 보낸다. DB에는 쿠키 대신 해시만 남긴다", async t => {
  const { app, browser } = await setup(t);
  const repository = rankingRepository(app.store.database);
  for (let i = 0; i < 101; i++) repository.save({ game: "darts", owner: "browser:" + String(i).padStart(64, "0") + ":a", name: "a", member: false, score: 100, now: i });
  const user = browser();
  await user.list();
  const { body } = await user.add(darts(5), "꼴찌");
  assert.deepEqual([body.total, body.ranking.length, body.ranking.at(-1).rank, body.result.rank], [102, 101, 102, 102]);
  assert.ok(!JSON.stringify(body).includes("browser:"));
  assert.ok(!JSON.stringify(app.store.database.prepare("SELECT * FROM game_scores").all()).includes(user.jar.get("flow_ranking")));
});

test("요트 점수는 족보마다 나올 수 있는 값만 받고 보너스를 더한다", () => {
  assert.equal(scoreOf("yacht", best), 325);
  for (const [category, points] of [[0, 6], [1, 3], [6, 4], [7, 4], [9, 14], [10, 15], [11, 49]]) {
    assert.equal(scoreOf("yacht", best.map((value, i) => i === category ? points : value)), null);
  }
  assert.equal(scoreOf("yacht", [...best.slice(0, 11), null]), null);
  assert.equal(rankingName("치즈".normalize("NFD")), "치즈");
});

const allowed = (old, sign, next) => sign === "<" ? old < next : old > next;
// AWS 없이 랭킹이 쓰는 조건만 흉내 내는 가짜 클라이언트.
function fakeDynamo() {
  const items = new Map([["ACCOUNT#admin_cat|PROFILE", { username: "Admin_Cat", isAdmin: true }]]), id = key => key.PK + "|" + key.SK;
  const client = { async send({ input }) {
    await new Promise(resolve => setImmediate(resolve));
    if (input.RequestItems) return { Responses: { "fake-dev": input.RequestItems["fake-dev"].Keys.flatMap(key => items.get(id(key)) ?? []) } };
    if (input.KeyConditionExpression) {
      const { ":pk": pk, ":prefix": prefix } = input.ExpressionAttributeValues;
      assert.ok(prefix); // DynamoDB는 빈 키 조건을 받지 않는다.
      return { Items: [...items.values()].filter(({ PK, SK }) => PK === pk && SK.startsWith(prefix)) };
    }
    const sign = input.ConditionExpression.match(/^attribute_not_exists\(PK\) OR #s([<>]):s$/)[1];
    const old = items.get(id(input.Item));
    if (old && !allowed(old[input.ExpressionAttributeNames["#s"]], sign, input.ExpressionAttributeValues[":s"])) {
      throw Object.assign(new Error(), { name: "ConditionalCheckFailedException" });
    }
    items.set(id(input.Item), input.Item);
    return {};
  } };
  return createRanking(createDynamoClient({ tableName: "fake-dev", region: "ap-southeast-2", client, rawClient: { destroy() {} } }));
}
// 분리 테이블용 가짜 클라이언트. 목록은 한 건씩 나눠 줘서 여러 페이지를 끝까지 읽는지 본다.
function fakeSplit() {
  const items = new Map(), id = key => key.game + "|" + key.owner;
  return createSplitRanking({ async send({ input }) {
    await new Promise(resolve => setImmediate(resolve));
    if (input.RequestItems) return { Responses: { admins: input.RequestItems.admins.Keys.filter(({ username }) => username === "admin_cat") } };
    assert.equal(input.TableName, "scores");
    if (input.KeyConditionExpression) {
      assert.equal(input.ConsistentRead, true);
      const found = [...items.values()].filter(({ game }) => game === input.ExpressionAttributeValues[":game"]), at = input.ExclusiveStartKey?.at ?? 0;
      return { Items: found.slice(at, at + 1), ...(at + 1 < found.length && { LastEvaluatedKey: { at: at + 1 } }) };
    }
    const sign = input.ConditionExpression.match(/^attribute_not_exists\(#game\) OR #score ([<>]) :score$/)[1];
    const old = items.get(id(input.Item));
    if (old && !allowed(old.score, sign, input.ExpressionAttributeValues[":score"])) {
      throw Object.assign(new Error(), { name: "ConditionalCheckFailedException" });
    }
    items.set(id(input.Item), input.Item);
    return {};
  } }, { scoresTable: "scores", administratorsTable: "admins" });
}
function sqlite(t) {
  const store = createChatStore({ databasePath: ":memory:" });
  t.after(() => store.close());
  store.database.prepare("INSERT INTO accounts VALUES(?,?,?)").run("Admin_Cat", Buffer.alloc(16), Buffer.alloc(32));
  store.database.prepare("INSERT INTO administrators VALUES(?)").run("Admin_Cat");
  return rankingRepository(store.database);
}
for (const [driver, create] of [["SQLite", sqlite], ["DynamoDB", fakeDynamo], ["분리 DynamoDB", fakeSplit]]) {
  test(driver + " 저장소: 높은 점수만 덮어쓰고 같은 점수는 먼저 올린 순서다", async t => {
    const repository = create(t);
    const save = (owner, score, now, name = owner, member = false) => repository.save({ game: "darts", owner, name, member, score, now });
    assert.deepEqual([await save("a", 50, 5), await save("a", 50, 6), await save("a", 40, 7), await save("b", 50, 3)], [true, false, false, true]);
    assert.ok(await save("c", 10, 1));
    assert.ok(await save("c", 90, 9, "C"));
    await save("account:admin_cat", 300, 1, "Admin_Cat", true);
    await save("account:cat_a", 20, 1, "Cat_A", true);
    assert.deepEqual((await repository.list("darts")).map(({ owner, name, member, score, createdAt }) => [owner, name, member, score, createdAt]),
      [["c", "C", false, 90, 9], ["b", "b", false, 50, 3], ["a", "a", false, 50, 5], ["account:cat_a", "Cat_A", true, 20, 1]]);
    assert.deepEqual(await repository.list("yacht"), []);
  });
  test(driver + " 저장소: 시간을 겨루는 게임은 더 짧은 시간만 덮어쓰고 짧은 순서다", async t => {
    const repository = create(t);
    for (const game of ["baseball", "word"]) {
      const save = (owner, score, now) => repository.save({ game, owner, name: owner, member: false, score, now });
      assert.deepEqual([await save("a", 9000, 5), await save("a", 9000, 6), await save("a", 12000, 7), await save("b", 9000, 3)], [true, false, false, true]);
      assert.ok(await save("c", 30000, 1));
      assert.ok(await save("c", 8999, 9));
      assert.ok(await save("d", 100000, 1));
      assert.deepEqual((await repository.list(game)).map(({ owner, score, createdAt }) => [owner, score, createdAt]),
        [["c", 8999, 9], ["b", 9000, 3], ["a", 9000, 5], ["d", 100000, 1]]);
    }
  });
}
