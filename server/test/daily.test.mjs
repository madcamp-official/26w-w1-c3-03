import assert from "node:assert/strict";
import { test } from "node:test";
import { createDaily } from "../db/dynamodb/daily.mjs";
import { createDynamoClient } from "../db/dynamodb/client.mjs";
import { createSplitDaily } from "../db/dynamodb/split-daily.mjs";
import { dailyRepository } from "../db/daily.mjs";
import { createChatStore } from "../db/store.mjs";
import { toJamo } from "../games/jamo.mjs";
import { words } from "../games/words.mjs";
import { startServer } from "./helpers.mjs";

const at = Date.parse("2027-01-10T03:00:00Z"); // 한국 시간 정오
const midnight = Date.parse("2027-01-10T15:00:00Z");
const misses = answer => words.map(toJamo).filter(text => text !== toJamo(answer)).slice(0, 8);
const miss = answer => misses(answer)[0];

async function setup(t, now = at) {
  t.mock.timers.enable({ apis: ["Date"], now });
  const app = await startServer(t);
  const url = app.url + "/api/auth/";
  const send = (path, cookie, body) => fetch(url + path, { method: body ? "POST" : "GET",
    headers: { cookie, ...(body && { "Content-Type": "application/json" }) }, body: body && JSON.stringify(body) });
  // 쿠키를 모아 두는 브라우저 하나
  async function browser() {
    const jar = new Map();
    const call = async (path, body) => {
      const response = await send(path, [...jar].map(pair => pair.join("=")).join("; "), body);
      for (const line of response.headers.getSetCookie()) { const [name, value] = line.split(";")[0].split("="); jar.set(name, value); }
      return { status: response.status, headers: response.headers, body: await response.json() };
    };
    const daily = body => call("daily", body);
    const user = { jar, daily, login: username => call("login", { username, password: "test-password" }), logout: () => call("logout", {}),
      start: () => daily({ action: "start" }), register: (name, day = "2027-01-10") => daily({ action: "register", day, name }),
      guess: (text, day = "2027-01-10") => { t.mock.timers.setTime(Date.now() + 1000); return daily({ action: "guess", day, text }); } };
    user.first = await daily();
    return user;
  }
  const signup = username => send("signup", "", { username, password: "test-password" });
  const answer = (day = "2027-01-10") => app.store.database.prepare("SELECT word FROM daily_words WHERE day=?").get(day)?.word;
  return { app, send, browser, signup, answer };
}

test("오늘의 단어는 맞히기 전에 정답을 보내지 않고 손님은 이름을 등록해야 랭킹에 오른다", async t => {
  const { browser, answer } = await setup(t);
  const one = await browser();
  assert.deepEqual(one.first.body, { day: "2027-01-10", username: null, admin: false, total: 0, average: null, ranking: [], play: null });
  assert.match(one.first.headers.get("set-cookie"), /^flow_daily=[a-f0-9]{48}; HttpOnly; Path=\/api\/auth\/daily; SameSite=Lax/);
  const started = await one.start();
  assert.deepEqual(started.body.play, { guesses: [] });
  const wrong = await one.guess(miss(answer()));
  assert.equal(wrong.body.play.guesses.length, 1);
  assert.equal(wrong.body.play.guesses[0].marks.length, 5);
  for (const { body } of [started, wrong]) assert.ok(!JSON.stringify(body).includes(answer()));
  // 새로고침해도 이어서 한다.
  assert.deepEqual((await one.daily()).body.play, wrong.body.play);
  const { body } = await one.guess(toJamo(answer()));
  assert.equal(body.play.answer, answer());
  assert.deepEqual([body.ranking, body.total, body.average], [[], 1, { tries: 2, elapsed: 2000 }]);
  assert.deepEqual(body.play.result, { solvedAt: at + 2000, elapsed: 2000, tries: 2, rank: null, unnamed: true });
  const named = (await one.register(" 졸린  냥이 ")).body;
  assert.deepEqual(named.ranking, [{ rank: 1, name: "졸린 냥이", member: false, solvedAt: at + 2000, elapsed: 2000, tries: 2, mine: true }]);
  assert.deepEqual(named.play.result, named.ranking[0]);
  // 이름은 한 번만 정한다.
  assert.equal((await one.register("다른 냥이")).body.play.result.name, "졸린 냥이");
  // 하루에 한 번만 할 수 있다.
  await one.start();
  const again = await one.guess(miss(answer()));
  assert.equal(again.body.play.guesses.length, 2);
  assert.equal(again.body.ranking[0].solvedAt, at + 2000);
  // 다른 사람에게는 정답도 내 표시도 보이지 않는다.
  const other = await browser();
  assert.deepEqual(other.first.body.ranking, [{ rank: 1, name: "졸린 냥이", member: false, solvedAt: at + 2000, elapsed: 2000, tries: 2 }]);
  assert.ok(!JSON.stringify(other.first.body).includes(answer()));
});

test("모두 같은 단어를 받고 등록한 순서가 아니라 먼저 맞힌 순서로 보여 준다", async t => {
  const { browser, signup, answer } = await setup(t);
  await signup("Word_Cat");
  const [guest, member] = [await browser(), await browser()];
  await member.login("word_cat");
  await guest.start();
  const word = answer();
  await member.start();
  assert.equal(answer(), word);
  await guest.guess(toJamo(word));
  // 회원은 등록하지 않아도 바로 오른다.
  assert.equal((await member.guess(toJamo(word))).body.play.result.rank, 1);
  const { body } = await guest.register("졸린 냥이");
  assert.deepEqual(body.ranking.map(({ rank, name, mine }) => [rank, name, mine]), [[1, "졸린 냥이", true], [2, "Word_Cat", undefined]]);
  assert.equal(body.play.result.rank, 1);
});

test("로그인하거나 브라우저를 바꿔도 같은 날 다시 할 수 없다", async t => {
  const { browser, signup, answer } = await setup(t);
  for (const name of ["Word_One", "Word_Two"]) await signup(name);
  // 손님으로 맞힌 뒤 로그인해도 다시 할 수 없고 그 기록이 계정으로 옮겨진다.
  const shared = await browser();
  await shared.start();
  await shared.guess(toJamo(answer()));
  await shared.login("Word_One");
  await shared.start();
  const after = (await shared.daily()).body;
  assert.equal(after.total, 1);
  assert.deepEqual([after.username, after.play.result.name], ["Word_One", "Word_One"]);
  // 계정으로 시작했으면 다른 브라우저에서도 이어서 한다.
  const [phone, laptop] = [await browser(), await browser()];
  await phone.login("Word_Two");
  await phone.start();
  await phone.guess(miss(answer()));
  await laptop.start();
  await laptop.login("Word_Two");
  assert.equal((await laptop.daily()).body.play.guesses.length, 1);
  assert.equal((await laptop.guess(toJamo(answer()))).body.play.result.name, "Word_Two");
  assert.equal((await phone.daily()).body.play.answer, answer());
  assert.equal((await phone.daily()).body.total, 2);
});

test("손님으로 시작하고 맞히기 전에 로그인하면 아이디로 올라간다", async t => {
  const { browser, signup, answer } = await setup(t);
  await signup("Late_Cat");
  const one = await browser();
  await one.start();
  await one.login("Late_Cat");
  assert.equal((await one.guess(toJamo(answer()))).body.play.result.name, "Late_Cat");
});

test("손님으로 맞힌 뒤 로그인하면 랭킹의 이름만 아이디로 바뀐다", async t => {
  const { browser, signup, answer } = await setup(t);
  for (const name of ["Name_A", "Name_B"]) await signup(name);
  const [one, two] = [await browser(), await browser()];
  await one.start();
  await one.guess(toJamo(answer()));
  const before = (await one.register("치즈")).body;
  await two.start();
  await two.guess(toJamo(answer()));
  await two.register("고등어");
  await one.login("name_a");
  const { body } = await one.daily();
  assert.deepEqual(body.play.result, { ...before.play.result, name: "Name_A", member: true });
  assert.equal(body.total, 2);
  assert.deepEqual((await two.daily()).body.ranking.map(({ name }) => name), ["Name_A", "고등어"]);
  // 다른 기기에서도 그 계정의 기록으로 이어진다.
  const phone = await browser();
  await phone.login("Name_A");
  assert.equal((await phone.daily()).body.play.answer, answer());
  // 한번 붙은 계정은 로그아웃하거나 다른 계정으로 로그인해도 바뀌지 않는다.
  await one.logout();
  assert.equal((await one.daily()).body.play.result.name, "Name_A");
  await one.login("Name_B");
  assert.equal((await one.daily()).body.play.result.name, "Name_A");
  // 이미 기록이 있는 계정으로 로그인하면 손님 기록은 등록한 이름으로 남는다.
  await two.login("Name_A");
  assert.equal((await two.daily()).body.play.result.rank, 1);
  assert.deepEqual((await two.daily()).body.ranking.map(({ name }) => name), ["Name_A", "고등어"]);
});

test("평균은 맞힌 사람만 세고 시작하지 않아도 볼 수 있다", async t => {
  const { browser, answer } = await setup(t);
  const [one, two] = [await browser(), await browser()];
  await one.start();
  await two.start();
  for (const text of misses(answer())) assert.equal((await one.guess(text)).body.play.answer, undefined);
  // 이미 낸 답을 다시 보내도 횟수가 늘지 않는다.
  assert.equal((await one.guess(miss(answer()))).body.play.guesses.length, 8);
  await two.guess(toJamo(answer()));
  const { body } = (await browser()).first; // 이름을 등록하지 않아도 평균에는 들어간다.
  // 추측마다 1초가 지난다. 두 사람은 같은 시각에 시작했다.
  assert.deepEqual([body.total, body.average, body.play], [1, { tries: 1, elapsed: 10000 }, null]);
  const last = (await one.guess(toJamo(answer()))).body;
  assert.equal(last.play.result.tries, 9);
  assert.deepEqual([last.total, last.average], [2, { tries: 5, elapsed: 10500 }]);
});

test("관리자는 랭킹과 평균에서 빠지고 다음 사람이 그 등수를 받는다", async t => {
  const { app, browser, signup, answer } = await setup(t);
  for (const name of ["Boss_Cat", "Boss_Two"]) { await signup(name); app.store.database.prepare("INSERT INTO administrators VALUES(?)").run(name); }
  const [boss, second, guest] = [await browser(), await browser(), await browser()];
  await boss.login("boss_cat");
  assert.equal((await boss.daily()).body.admin, true);
  await boss.start();
  const own = (await boss.guess(toJamo(answer()))).body;
  assert.deepEqual([own.total, own.average, own.ranking, own.play.answer], [0, null, [], answer()]);
  assert.deepEqual([own.play.result.rank, own.play.result.tries], [null, 1]);
  await second.login("Boss_Two");
  await second.start();
  for (const text of misses(answer())) await second.guess(text);
  await guest.start();
  await guest.guess(toJamo(answer()));
  const { body } = await guest.register("치즈");
  assert.deepEqual([body.total, body.average.tries, body.ranking.map(({ rank, name }) => [rank, name])], [1, 1, [[1, "치즈"]]]);
  // 손님으로 맞힌 뒤 관리자로 로그인해도 빠진다.
  const [late, name] = [await browser(), "Boss_Late"];
  await signup(name);
  app.store.database.prepare("INSERT INTO administrators VALUES(?)").run(name);
  await late.start();
  assert.equal((await late.guess(toJamo(answer()))).body.total, 2);
  await late.login(name);
  const moved = (await late.daily()).body;
  assert.deepEqual([moved.total, moved.average, moved.play.result.rank], [1, body.average, null]);
});

test("맞히지 않았거나 로그인했거나 이름이 잘못되면 이름을 등록하지 않는다", async t => {
  const { browser, signup, answer } = await setup(t);
  await signup("Name_A");
  const one = await browser();
  assert.equal((await one.register("치즈")).status, 409);
  await one.start();
  assert.equal((await one.register("치즈")).status, 409);
  await one.guess(toJamo(answer()));
  for (const name of ["", "가".repeat(13), "\u3164", undefined]) assert.equal((await one.register(name)).status, 400);
  assert.equal((await one.register("치즈", "2027-01-09")).status, 409);
  await one.login("Name_A");
  assert.equal((await one.register("치즈")).status, 409);
  assert.deepEqual((await one.daily()).body.ranking.map(({ name }) => name), ["Name_A"]);
  // 로그아웃해도 회원의 기록에는 이름을 붙일 수 없다.
  await one.logout();
  assert.equal((await one.register("치즈")).status, 409);
});

test("로그인해서 시작한 기록은 로그아웃하거나 계정을 바꾸면 이어서 할 수 없다", async t => {
  const { browser, signup, answer } = await setup(t);
  for (const name of ["Name_A", "Name_B"]) await signup(name);
  const one = await browser();
  await one.login("name_a");
  await one.start();
  const text = toJamo(answer());
  await one.logout();
  assert.equal((await one.guess(text)).status, 403);
  await one.login("Name_B");
  assert.equal((await one.guess(text)).status, 403);
  assert.equal((await one.daily()).body.total, 0);
  await one.login("Name_A");
  assert.equal((await one.guess(text)).body.play.result.name, "Name_A");
});

test("깨진 JSON은 400, DB 오류는 503으로 답하고 DB 오류만 기록한다", async t => {
  const { app, browser } = await setup(t);
  const one = await browser();
  const count = () => app.store.database.prepare("SELECT COUNT(*) AS n FROM server_events WHERE operation='daily'").get().n;
  const broken = await fetch(app.url + "/api/auth/daily", { method: "POST", body: "{bad",
    headers: { "Content-Type": "application/json", cookie: "flow_daily=" + one.jar.get("flow_daily") } });
  assert.deepEqual([broken.status, count()], [400, 0]);
  app.store.database.exec("DROP TABLE daily_plays");
  assert.deepEqual([(await one.daily()).status, (await one.start()).status, count()], [503, 503, 2]);
});

test("한국 시간 자정에 단어가 바뀌고 어제 화면의 답은 받지 않는다", async t => {
  const { browser, answer } = await setup(t, midnight - 2001);
  const one = await browser();
  await one.start();
  assert.equal((await one.guess(miss(answer()))).status, 200); // 23:59:58
  const text = toJamo(answer());
  t.mock.timers.setTime(midnight - 1);
  assert.equal((await one.daily()).body.day, "2027-01-10");
  t.mock.timers.setTime(midnight);
  const next = (await one.daily()).body;
  assert.deepEqual([next.day, next.play, next.total], ["2027-01-11", null, 0]);
  assert.equal((await one.guess(text)).status, 409);
  assert.equal((await one.guess(text, "2027-01-11")).status, 409); // 시작하기 전
  await one.start();
  assert.notEqual(answer("2027-01-11"), answer());
});

test("최근 100일 동안 나온 단어는 다시 내지 않는다", async t => {
  const { app, browser, answer } = await setup(t);
  const insert = app.store.database.prepare("INSERT INTO daily_words VALUES(?,?)");
  words.slice(0, 100).forEach((word, i) => insert.run(new Date(at - (i + 1) * 86400000).toISOString().slice(0, 10), word));
  await (await browser()).start();
  assert.ok(!words.slice(0, 100).includes(answer()));
});

test("잘못된 요청을 거절하고 같은 답을 동시에 보내도 한 번만 기록한다", async t => {
  const { app, send, browser, answer } = await setup(t);
  assert.equal((await send("daily", "", { action: "start" })).status, 400); // 쿠키가 없다.
  const one = await browser();
  assert.equal((await one.guess("ㅅㅜㅂㅏㄱ")).status, 409); // 시작하기 전
  await one.start();
  for (const text of [undefined, 1, "", "수박", "ㅅㅜㅂㅏ", "ㅏㅏㅏㅏㅏ", "abcde", ["ㅅㅜㅂㅏㄱ"]]) assert.equal((await one.guess(text)).status, 400);
  assert.equal((await one.daily({ action: "other" })).status, 400);
  assert.equal((await fetch(app.url + "/api/auth/daily", { method: "DELETE" })).status, 405);
  assert.equal((await fetch(app.url + "/api/auth/daily", { method: "POST", body: "{}" })).status, 415);
  await one.guess(miss(answer()));
  assert.equal((await one.daily({ action: "guess", day: "2027-01-10", text: miss(answer()) })).status, 429);
  t.mock.timers.setTime(Date.now() + 1000);
  const text = toJamo(answer());
  await Promise.all([1, 2, 3].map(() => one.daily({ action: "guess", day: "2027-01-10", text })));
  const { body } = await one.daily();
  assert.deepEqual([body.total, body.play.guesses.length], [1, 2]);
});

test("DB에는 쿠키 대신 해시만 남긴다", async t => {
  const { app, browser } = await setup(t);
  const one = await browser();
  await one.start();
  const saved = JSON.stringify(app.store.database.prepare("SELECT * FROM daily_plays").all());
  assert.ok(!saved.includes(one.jar.get("flow_daily")));
  assert.match(JSON.parse(saved)[0].browser, /^[a-f0-9]{64}$/);
});

// AWS 없이 오늘의 단어가 쓰는 조건만 흉내 내는 가짜 클라이언트.
function fakeDynamo(_, admin) {
  const items = new Map([["ACCOUNT#" + admin.toLowerCase() + "|PROFILE", { username: admin, isAdmin: true }]]), id = key => key.PK + "|" + key.SK;
  const allowed = ({ ConditionExpression: condition, ExpressionAttributeValues: values }, old) =>
    condition === "attribute_not_exists(PK)" ? !old : condition === "#v=:v" ? old?.version === values[":v"] : assert.fail(condition);
  const client = { async send({ input }) {
    await new Promise(resolve => setImmediate(resolve));
    if (input.RequestItems) return { Responses: { "fake-dev": input.RequestItems["fake-dev"].Keys.flatMap(key => items.get(id(key)) ?? []) } };
    if (input.Key) return { Item: structuredClone(items.get(id(input.Key))) };
    if (input.KeyConditionExpression) {
      const { ":pk": pk, ":prefix": prefix, ":low": low, ":high": high } = input.ExpressionAttributeValues;
      const found = [...items.values()].filter(({ PK, SK }) => PK === pk && (prefix === undefined ? SK >= low && SK <= high : SK.startsWith(prefix)))
        .sort((a, b) => (a.SK < b.SK ? -1 : 1) * (input.ScanIndexForward ? 1 : -1));
      return { Items: structuredClone(found.slice(0, input.Limit)) };
    }
    const puts = input.Item ? [input] : input.TransactItems.map(({ Put }) => Put);
    if (!puts.every(put => allowed(put, items.get(id(put.Item))))) throw Object.assign(new Error(), input.Item
      ? { name: "ConditionalCheckFailedException" }
      : { name: "TransactionCanceledException", CancellationReasons: [{ Code: "ConditionalCheckFailed" }] });
    for (const { Item } of puts) items.set(id(Item), structuredClone(Item));
    return {};
  } };
  return createDaily(createDynamoClient({ tableName: "fake-dev", region: "ap-southeast-2", client, rawClient: { destroy() {} } }));
}

// 분리 테이블용 가짜 클라이언트. 트랜잭션의 조건을 모두 통과해야 저장한다.
function fakeSplit(_, admin) {
  const items = new Map([["admins|" + admin.toLowerCase(), { username: admin.toLowerCase() }]]);
  const id = (table, key) => table + "|" + (table === "admins" ? key.username : key.day + "|" + (key.browser ?? ""));
  const allowed = ({ ConditionExpression: condition, ExpressionAttributeValues: values }, old) =>
    condition === "attribute_not_exists(#day)" ? !old
      : condition === "#version = :version AND attribute_exists(#day)" ? old?.version === values[":version"] : assert.fail(condition);
  const client = { async send({ input }) {
    await new Promise(resolve => setImmediate(resolve));
    if (input.RequestItems) return { Responses: { admins: input.RequestItems.admins.Keys.flatMap(key => items.get(id("admins", key)) ?? []) } };
    if (input.Key) return { Item: structuredClone(items.get(id(input.TableName, input.Key))) };
    if (input.KeyConditionExpression || input.FilterExpression) {
      const day = input.ExpressionAttributeValues[":day"];
      return { Items: structuredClone([...items].filter(([key, item]) => key.startsWith(input.TableName + "|") &&
        (input.KeyConditionExpression ? item.day === day : item.day < day)).map(([, item]) => item)) };
    }
    const puts = input.Item ? [input] : input.TransactItems.map(({ Put }) => Put);
    if (!puts.every(put => allowed(put, items.get(id(put.TableName, put.Item))))) throw Object.assign(new Error(), input.Item
      ? { name: "ConditionalCheckFailedException" }
      : { name: "TransactionCanceledException", CancellationReasons: [{ Code: "ConditionalCheckFailed" }] });
    for (const { TableName, Item } of puts) items.set(id(TableName, Item), structuredClone(Item));
    return {};
  } };
  return createSplitDaily(client, { wordsTable: "words", playsTable: "plays", administratorsTable: "admins" });
}

function sqlite(t, admin) {
  const store = createChatStore({ databasePath: ":memory:" });
  t.after(() => store.close());
  for (const name of ["Cat_A", "Cat_B", admin]) store.database.prepare("INSERT INTO accounts VALUES(?,?,?)").run(name, Buffer.alloc(16), Buffer.alloc(32));
  store.database.prepare("INSERT INTO administrators VALUES(?)").run(admin);
  return dailyRepository(store.database);
}

for (const [driver, create] of [["SQLite", sqlite], ["DynamoDB", fakeDynamo], ["분리 DynamoDB", fakeSplit]]) {
  test(driver + " 저장소: 먼저 저장된 정답과 기록만 남고 계정은 하루에 하나만 갖는다", async t => {
    const repository = create(t, "Admin_Cat"), day = "2027-01-10";
    assert.equal(await repository.word(day), undefined);
    const saved = await Promise.all(["수박", "사과"].map(word => repository.saveWord(day, word)));
    assert.equal(saved[0], saved[1]);
    await repository.saveWord("2027-01-08", "포도");
    await repository.saveWord("2027-01-09", "자두");
    assert.deepEqual(await repository.recentWords(day, 100), ["자두", "포도"]);
    assert.deepEqual(await repository.recentWords(day, 1), ["자두"]);

    assert.equal(await repository.play(day, "a", "Cat_A"), undefined);
    await repository.start({ day, browser: "a", username: "Cat_A", now: 1 });
    await repository.start({ day, browser: "a", username: null, now: 2 }); // 이미 시작한 브라우저
    await repository.start({ day, browser: "b", username: "cat_a", now: 3 }); // 이미 시작한 계정
    assert.equal(await repository.play(day, "b", null), undefined);
    const play = await repository.play(day, "b", "cat_a");
    assert.deepEqual([play.browser, play.username, play.startedAt, play.solvedAt, play.guesses], ["a", "Cat_A", 1, null, []]);

    const guess = (from, text, solved, now, username = null) => repository.guess(from, { username, text, solved, now });
    assert.deepEqual((await Promise.all([guess(play, "ㄱ", false, 5), guess(play, "ㄴ", false, 5)])).sort(), [false, true]);
    assert.ok(await guess(await repository.play(day, "a"), "ㄷ", true, 9));
    const done = await repository.play(day, "a");
    assert.deepEqual([done.guesses.length, done.guessedAt, done.solvedAt], [2, 9, 9]);

    // 손님으로 시작한 뒤 아이디를 붙인다. 이미 그 계정의 기록이 있으면 붙이지 않는다.
    await repository.start({ day, browser: "c", username: null, now: 4 });
    const guest = await repository.play(day, "c");
    assert.equal(await guess(guest, "ㄱ", true, 6, "Cat_A"), false);
    assert.ok(await guess(guest, "ㄱ", true, 6, "Cat_B"));
    assert.equal((await repository.play(day, "z", "Cat_B")).browser, "c");
    // 못 맞힌 기록은 맞힌 기록 뒤에 오고, 관리자는 빠진다.
    await repository.start({ day, browser: "d", username: null, now: 5 });
    await repository.start({ day, browser: "e", username: "Admin_Cat", now: 5 });
    await guess(await repository.play(day, "e"), "ㄱ", true, 5);
    for (const text of ["ㄱ", "ㄴ"]) await guess(await repository.play(day, "d"), text, false, 7);
    assert.deepEqual((await repository.plays(day)).map(({ browser, username, startedAt, solvedAt, tries }) => [browser, username, startedAt, solvedAt, tries]),
      [["c", "Cat_B", 4, 6, 1], ["a", "Cat_A", 1, 9, 2], ["d", null, 5, null, 2]]);
    assert.deepEqual(await repository.plays("2027-01-11"), []);

    // 손님이 맞힌 기록에만, 그 계정의 기록이 없을 때만 계정을 붙인다.
    const next = "2027-01-12";
    for (const browser of ["f", "g"]) await repository.start({ day: next, browser, username: null, now: 1 });
    assert.equal(await repository.claim(await repository.play(next, "f"), "Cat_A"), false); // 아직 못 맞혔다.
    for (const browser of ["f", "g"]) await guess(await repository.play(next, browser), "ㄱ", true, 2);
    const solved = await repository.play(next, "f");
    assert.deepEqual((await Promise.all([1, 2].map(() => repository.claim(solved, "Cat_A")))).sort(), [false, true]);
    const claimed = await repository.play(next, "z", "Cat_A");
    assert.deepEqual([claimed.browser, claimed.username, claimed.solvedAt, claimed.guesses], ["f", "Cat_A", 2, ["ㄱ"]]);
    assert.equal(await repository.claim(claimed, "Cat_B"), false);
    assert.equal(await repository.claim(await repository.play(next, "g"), "Cat_A"), false);
    assert.equal((await repository.play(next, "g")).username, null);
    // 손님이 맞힌 기록에만 이름을 한 번 붙인다.
    await repository.start({ day: next, browser: "h", username: null, now: 3 });
    assert.equal(await repository.name(await repository.play(next, "h"), "치즈"), false);
    assert.equal(await repository.name(claimed, "치즈"), false);
    assert.equal(await repository.name(await repository.play(next, "g"), "치즈"), true);
    assert.equal(await repository.name(await repository.play(next, "g"), "고등어"), false);
    assert.equal((await repository.play(next, "g")).name, "치즈");
    assert.deepEqual((await repository.plays(next)).map(({ browser, name }) => [browser, name ?? null]), [["f", null], ["g", "치즈"], ["h", null]]);
  });
}
