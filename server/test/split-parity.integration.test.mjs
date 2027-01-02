import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import catalog from "../catalog.json" with { type: "json" };
import { toJamo } from "../games/jamo.mjs";
import { words } from "../games/words.mjs";
import { boardRules } from "../db/dynamodb/migrate-to-split.mjs";
import { dayOf, parallel } from "../db/dynamodb/model.mjs";
import { dailyMessageKey } from "../db/dynamodb/split-admin-report.mjs";
import { splitDevelopmentTables as names, sqliteTables } from "../db/dynamodb/sqlite-table-schema.mjs";
import { planSplitRollback } from "../db/dynamodb/split-rollback-plan.mjs";
import { connectClient, dispatch, startServer } from "./helpers.mjs";

test("server uses split development tables through HTTP and Socket.IO", {
  skip: process.env.SPLIT_PARITY_INTEGRATION !== "1", timeout: 180000,
}, async t => {
  const schema = new Map(Object.entries(names).map(([logical, table]) => [table, sqliteTables[logical]]));
  const raw = new DynamoDBClient({ profile: "flowcat", region: "ap-southeast-2" });
  const doc = DynamoDBDocumentClient.from(raw, { marshallOptions: { removeUndefinedValues: true } });
  const written = new Map();
  const scope = "TEST#" + randomUUID() + "#";
  const sequenceKey = scope + "SEQUENCE";
  const logKeys = new Map([[names.server_events, "id"], [names.client_errors, "id"], [names.album_error_details, "error_id"]]);
  const dated = [names.daily_words, names.daily_plays, names.game_plays];
  const message = "private-chat-fixture-" + randomUUID();
  const failingMessage = "private-failed-fixture-" + randomUUID();
  let failNextCount = false;

  function physical(table, item) {
    if (!item) return item;
    if (table === names.board_entries && item.id === "SYSTEM#SEQUENCE") return { ...item, id: sequenceKey };
    if (table === names.rooms && item.id.startsWith("METRIC#MESSAGES#")) return { ...item, id: scope + item.id };
    if (dated.includes(table)) return { ...item, day: scope + item.day };
    if (table === names.game_scores) return { ...item, game: scope + item.game };
    const logKey = logKeys.get(table);
    if (logKey) return { ...item, [logKey]: scope + item[logKey] };
    return item;
  }
  const logical = (table, item) => item?.day?.startsWith(scope) && dated.includes(table)
    ? { ...item, day: item.day.slice(scope.length) } : item;
  function track(TableName, item) {
    const Key = Object.fromEntries(schema.get(TableName).map(name => [name, item[name]]));
    written.set(JSON.stringify([TableName, Key]), { TableName, Key });
  }
  const client = { async send(command, options) {
    const input = command.input, table = input.TableName;
    const payload = JSON.stringify(input);
    assert.ok(!payload.includes(message) && !payload.includes(failingMessage), "chat body reached DynamoDB");
    if (failNextCount && input.TransactItems?.some(op =>
      op.Update?.TableName === names.rooms && op.Update.UpdateExpression === "ADD message_count :one")) {
      failNextCount = false;
      throw Object.assign(new Error("Injected message count outage"), { name: "FixtureOutage" });
    }
    const request = { ...input };
    if (input.Key) request.Key = physical(table, input.Key);
    if (input.Item) request.Item = physical(table, input.Item);
    if (input.TransactItems) request.TransactItems = input.TransactItems.map(item => {
      const [type, op] = Object.entries(item)[0];
      const property = op.Item ? "Item" : "Key";
      return { [type]: { ...op, [property]: physical(op.TableName, op[property]) } };
    });
    if (input.ExpressionAttributeValues?.[":day"] && dated.includes(table)) {
      request.ExpressionAttributeValues = { ...input.ExpressionAttributeValues, ":day": scope + input.ExpressionAttributeValues[":day"] };
    }
    if (table === names.game_scores && input.KeyConditionExpression) {
      request.ExpressionAttributeValues = { ":game": scope + input.ExpressionAttributeValues[":game"] };
    }
    if (table === names.daily_words && input.FilterExpression) {
      request.FilterExpression += " AND begins_with(#day, :scope)";
      request.ExpressionAttributeValues[":scope"] = scope;
    }
    if (logKeys.has(table) && !input.Item && !input.Key) {
      request.FilterExpression = (input.FilterExpression ? "(" + input.FilterExpression + ") AND " : "") +
        "begins_with(#logKey, :scope)";
      request.ExpressionAttributeNames = { ...input.ExpressionAttributeNames, "#logKey": logKeys.get(table) };
      request.ExpressionAttributeValues = { ...input.ExpressionAttributeValues, ":scope": scope };
    }
    const result = await doc.send(new command.constructor(request), options);
    if (request.Item) track(table, request.Item);
    if (input.UpdateExpression && (logKeys.has(table) || table === names.game_plays)) track(table, request.Key);
    for (const op of request.TransactItems ?? []) {
      if (op.Put) track(op.Put.TableName, op.Put.Item);
      if (op.Update?.TableName === names.rooms && op.Update.Key.id.startsWith(scope)) track(names.rooms, op.Update.Key);
    }
    if (result.Item) result.Item = logical(table, result.Item);
    if (result.Items) result.Items = result.Items.map(item => logical(table, item));
    return result;
  } };

  const failures = [];
  let app;
  try {
    app = await startServer(t, { driver: "dynamodb-split",
      storageOptions: { environment: "dev", region: "ap-southeast-2",
        rawClient: new DynamoDBClient({ profile: "flowcat", region: "ap-southeast-2" }), client },
      logger: { error(line) { failures.push(line); } },
    });
    const { accounts, board, daily, updateAdmin } = app.store.database;
    assert.deepEqual(await (await fetch(app.url + "/healthz")).json(), { ok: true });
    const seed = { id: sequenceKey, next: randomInt(2 ** 43, 2 ** 46) };
    await doc.send(new PutCommand({ TableName: names.board_entries, Item: seed, ConditionExpression: "attribute_not_exists(id)" }));
    track(names.board_entries, seed);

    const credentials = prefix => ({ username: prefix + randomBytes(6).toString("hex"), password: "test-only-password" });
    const user = credentials("Member"), operator = credentials("Admin");
    const boardCookie = "flow_board=" + randomBytes(24).toString("hex");
    const dailyCookie = () => "flow_daily=" + randomBytes(24).toString("hex");
    async function http(path, cookie = "", payload) {
      const response = await fetch(app.url + "/api/auth/" + path, {
        method: payload ? "POST" : "GET", headers: { cookie, ...(payload && { "Content-Type": "application/json" }) },
        body: payload && JSON.stringify(payload),
      });
      assert.ok(response.status < 500, JSON.stringify(failures));
      return { status: response.status, data: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] };
    }
    assert.deepEqual((await Promise.all([
      http("signup", "", user), http("signup", "", { ...user, username: user.username.toUpperCase() }),
    ])).map(response => response.status).sort(), [201, 409]);
    const registered = (await accounts.find(user.username)).username;
    assert.equal((await http("signup", "", operator)).status, 201);
    await updateAdmin("server CLI", "grant", operator.username);
    const member = await http("login", "", user), otherSession = await http("login", "", user);
    const boss = await http("login", "", operator);
    assert.equal(member.status, 200);
    assert.equal(otherSession.status, 200);
    assert.equal(boss.status, 200);

    const updateAlbum = (payload, cookie = member.cookie) => http("album", cookie, { owner: registered, ...payload });
    const guest = Array(catalog.cats.length).fill(null);
    guest[0] = { first: 100, count: 2147483647, unread: true };
    const imports = await Promise.all([updateAlbum({ action: "load", guest }), updateAlbum({ action: "load", guest })]);
    assert.ok(imports.every(result => result.data.entries[0].count === guest[0].count));
    assert.equal((await updateAlbum({ action: "read", cat: 0 })).data.entries[0].unread, false);
    const encounter = { action: "meet", cat: 0, requestId: randomUUID().replaceAll("-", "") };
    const encounters = await Promise.all([updateAlbum(encounter), updateAlbum(encounter, otherSession.cookie)]);
    assert.ok(encounters.every(result => result.data.entries[0].count === guest[0].count + 1 &&
      result.data.entries[0].unread === false));
    assert.equal((await updateAlbum({ ...encounter, requestId: [encounter.requestId] })).status, 400);

    const source = randomUUID().replaceAll("-", "");
    const progress = (clicks, wins) => updateAlbum({ action: "achievements",
      progress: { source, clicks, wins, spins: 0, secrets: ["buffet"] } });
    const updates = await Promise.all([progress(1, 7), progress(5, 2)]);
    assert.ok(updates.every(result => result.status === 200));
    assert.deepEqual((await progress(0, 0)).data, { clicks: 5, wins: 7, spins: 0, secrets: ["buffet"] });

    const create = await http("board", member.cookie + "; " + boardCookie, { category: "질문", title: "통합 테스트", body: "본문" });
    assert.equal(create.status, 201);
    const post = create.data.id, path = "board?id=" + post;
    assert.equal((await http("board?category=질문", otherSession.cookie)).data.posts.find(item => item.id === post).writer, 1);
    assert.equal((await http(path, boss.cookie)).data.writer, 0);
    assert.equal((await http(path, member.cookie, { body: "원글 작성자의 댓글" })).status, 201);
    const read = await http(path, otherSession.cookie);
    const commentId = read.data.comments[0].id;
    assert.deepEqual([read.data.writer, read.data.comments[0].writer, read.data.comments[0].mine], [1, 1, 1]);
    const reply = await http(path, boss.cookie, { body: "답글", replyTo: commentId });
    assert.equal(reply.status, 201);
    assert.equal((await http(path, member.cookie, { body: "대댓글", replyTo: reply.data.replyId })).status, 404);
    const reaction = (author, on = true) => board.react({ post, entry: post, author, emoji: "heart", on, limit: 5 });
    const [a, b] = [1, 2].map(() => randomBytes(32).toString("hex")); // stored authors are SHA-256 hashes
    const reactions = await Promise.all([reaction(a), reaction(b)]);
    assert.deepEqual(reactions.map(item => item.reactions.heart).sort(), [1, 2]);
    assert.equal((await reaction(a, false)).reactions.heart, 1);

    // An administrator can delete what members and guests wrote, but cannot edit it.
    const guestPost = await http("board", boardCookie, { category: "잡담", title: "비회원 글", body: "본문" });
    const guestPath = "board?id=" + guestPost.data.id;
    const guestComment = (await http(path, boardCookie, { body: "비회원 댓글" }), (await http(path)).data.comments.at(-1).id);
    const remove = { action: "delete" };
    assert.equal((await http(guestPath, member.cookie, remove)).status, 403);
    assert.equal((await http(guestPath, boss.cookie, { action: "edit", category: "잡담", title: "바꿈", body: "바꿈" })).status, 403);
    assert.equal((await http(path, boss.cookie, { ...remove, commentId: guestComment })).status, 200);
    assert.equal((await http(guestPath, boss.cookie, remove)).status, 200);
    assert.equal((await http(guestPath)).status, 404);
    assert.ok((await http(path)).data.comments.every(comment => comment.id !== guestComment));
    const audit = (await http("admin/dashboard?view=security", boss.cookie)).data.events.filter(event => event.actor === operator.username);
    assert.deepEqual(audit.map(event => [event.action, event.target]), [["delete_post", "글 " + guestPost.data.id],
      ["delete_comment", "글 " + post + " 댓글 " + guestComment]]);

    const memberDaily = member.cookie + "; " + dailyCookie(), guestDaily = dailyCookie(),
      adminDaily = boss.cookie + "; " + dailyCookie();
    const start = { action: "start" }, day = dayOf(Date.now());
    const today = await daily.saveWord(day, words[0]);
    const wrong = toJamo(words.find(word => toJamo(word) !== toJamo(today)));
    const guess = text => ({ action: "guess", text, day });
    const started = await Promise.all([
      http("daily", memberDaily, start), http("daily", member.cookie + "; " + dailyCookie(), start),
      http("daily", guestDaily, start), http("daily", adminDaily, start),
    ]);
    assert.ok(started.every(result => result.data.play.guesses.length === 0));
    const players = async () => (await daily.plays(day)).length; // administrators are left out
    assert.equal(await players(), 2);
    assert.equal((await http("daily", memberDaily, guess(wrong))).data.play.guesses.length, 1);
    await new Promise(resolve => setTimeout(resolve, 750));
    assert.equal((await http("daily", memberDaily, guess(wrong))).data.play.guesses.length, 1);
    const adminPlay = (await http("daily", adminDaily, guess(toJamo(today)))).data;
    assert.deepEqual([adminPlay.admin, adminPlay.total, adminPlay.average, adminPlay.play.result.rank], [true, 0, null, null]);
    const solved = (await http("daily", guestDaily, guess(toJamo(today)))).data;
    assert.deepEqual([solved.total, solved.ranking.length, solved.play.result.unnamed], [1, 0, true]);
    const ranked = (await http("daily", guestDaily, { action: "register", day, name: "졸린 냥이" })).data;
    assert.deepEqual([ranked.total, ranked.average.tries, ranked.ranking[0].rank], [1, 1, 1]);
    const late = credentials("Late");
    assert.equal((await http("signup", "", late)).status, 201);
    const lateLogin = await http("login", "", late);
    const claims = await Promise.all([1, 2].map(() => http("daily", lateLogin.cookie + "; " + guestDaily)));
    assert.ok(claims.every(result => result.status === 200));
    const claimed = (await http("daily", lateLogin.cookie + "; " + dailyCookie())).data;
    assert.deepEqual([await players(), claimed.total, claimed.play.result], [2, 1, { ...ranked.play.result, name: late.username, member: true }]);
    // A member who already played keeps that play, and the claimed one keeps its account.
    assert.equal((await http("daily", memberDaily)).data.play.guesses.length, 1);
    assert.equal((await http("daily", guestDaily)).data.ranking[0].name, late.username);

    const throws = (...scores) => [...scores, ...Array(9 - scores.length).fill(0)];
    const cookies = ["flow_ranking=" + randomBytes(24).toString("hex"), "flow_ranking=" + randomBytes(24).toString("hex")];
    const enter = (cookie, scores, name) => http("ranking", cookie, { game: "darts", scores, name });
    // Concurrent attempts by one member leave only the highest score.
    const attempts = await Promise.all([throws(50), throws(50, 50, 50), throws(50, 50)].map(scores => enter(member.cookie, scores)));
    assert.ok(attempts.every(result => result.status === 200));
    assert.equal((await enter(cookies[0], throws(50, 50), "치즈")).data.result.rank, 2);
    assert.equal((await enter(cookies[0], throws(30), "치즈")).data.result.saved, false);
    assert.equal((await enter(cookies[1], throws(30), "치즈")).data.result.rank, 3);
    assert.equal((await enter(boss.cookie, throws(50))).status, 403);
    const scores = async cookie => (await http("ranking?game=darts", cookie)).data.ranking.map(row => [row.rank, row.name, row.member, row.score, !!row.mine]);
    assert.deepEqual(await scores(cookies[0]), [[1, registered, true, 150, false], [2, "치즈", false, 100, true], [3, "치즈", false, 30, false]]);
    assert.equal((await http("ranking?game=yacht", member.cookie)).data.total, 0);
    // A member who becomes an administrator leaves the ranking, and returns when the role is removed.
    await updateAdmin("server CLI", "grant", registered);
    assert.deepEqual((await scores(cookies[1])).map(([rank, , , score]) => [rank, score]), [[1, 100], [2, 30]]);
    await updateAdmin("server CLI", "demote", registered);
    assert.equal((await scores(cookies[1])).length, 3);
    Object.assign(member, await http("login", "", user));
    Object.assign(otherSession, await http("login", "", user));

    const profile = await accounts.find(registered);
    const sessionHash = randomBytes(32).toString("hex"), now = Date.now();
    await Promise.all([
      accounts.login(profile, profile.password_hash, sessionHash, now + 60000, undefined, now),
      updateAdmin("server CLI", "revoke", registered),
    ]);
    assert.equal(await accounts.session(sessionHash, Date.now()), null);
    assert.equal((await http("me", member.cookie)).data.username, null);
    assert.equal((await http("me", otherSession.cookie)).data.username, null);
    assert.deepEqual(failures, []);

    const [first, second] = await Promise.all([connectClient(t, app.url), connectClient(t, app.url)]);
    const authenticated = await http("me", boss.cookie);
    const matched = Promise.all([once(first, "matched"), once(second, "matched")]);
    await dispatch(app, first, "join_queue", { sessionId: authenticated.data.sessionId, outfit: ["paw"], games: ["tic"] });
    await dispatch(app, second, "join_queue", { games: ["tic"] });
    const [, [partner]] = await matched;
    assert.deepEqual(partner.partnerOutfit, ["paw"]);
    const room = [...app.state.rooms.values()][0];
    const readItem = async (TableName, Key) => (await doc.send(new GetCommand({ TableName, Key, ConsistentRead: true }))).Item;
    async function deliver(text) {
      const received = Promise.all([once(first, "new_message"), once(second, "new_message")]);
      await dispatch(app, first, "send_message", { text });
      const [[mine], [theirs]] = await received;
      assert.deepEqual([mine.sender, theirs.sender, mine.text, theirs.text], ["me", "partner", text, text]);
      await app.store.drain();
      return mine.sentAt;
    }
    const sentAt = await deliver(message);
    const metric = scope + dailyMessageKey(sentAt, room.id);
    assert.equal((await readItem(names.rooms, { id: metric })).message_count, 1);
    const participants = await Promise.all([...room.databaseRecord.participantIds.values()].map(id => readItem(names.participants, { id })));
    assert.ok(participants.every(row => row.room_id === room.id && /^[0-9a-f]{64}$/.test(row.client_id_hash)));
    failNextCount = true;
    await deliver(failingMessage);
    assert.equal(failNextCount, false);
    // Accepting an invitation counts one duel. Concurrent solo starts are all counted.
    await dispatch(app, first, "game_action", { revision: 0, action: "invite", kind: "tic" });
    await dispatch(app, second, "game_action", { revision: 1, action: "accept" });
    const solos = await Promise.all(["tic", "tic", "yacht"].map(game => http("plays", "", { game })));
    assert.ok(solos.every(result => result.status === 200));
    await app.store.drain();
    const played = (await http("admin/dashboard?days=7", boss.cookie)).data;
    const today2 = dayOf(Date.now());
    assert.deepEqual(played.plays.map(row => [row.day, row.mode, row.game, row.plays]).sort(),
      [[today2, "duel", "tic", 1], [today2, "solo", "tic", 2], [today2, "solo", "yacht", 1]]);
    const left = once(second, "partner_left");
    await dispatch(app, first, "leave_room");
    await left;
    await app.store.drain();
    const closed = await readItem(names.rooms, { id: room.id });
    assert.deepEqual([closed.status, closed.message_count], ["CLOSED", 1]);
    assert.ok(closed.ended_at >= closed.started_at);
    const dashboard = await http("admin/dashboard?view=health", boss.cookie);
    assert.ok(dashboard.data.failures.some(entry => entry.operation === "count_message" && entry.code === "FIXTUREOUTAGE"));
    assert.equal(failures.length, 1);

    // Everything the running server wrote must fit back into the single table.
    const splitItems = {};
    await parallel([...written.values()], async ({ TableName, Key }) => {
      const item = await readItem(TableName, Key);
      if (!item) return;
      const table = Object.keys(names).find(name => names[name] === TableName), partition = sqliteTables[table][0];
      const id = item[partition] === sequenceKey ? "SYSTEM#SEQUENCE" : item[partition].replace(scope, "");
      (splitItems[table] ??= []).push({ ...item, [partition]: id });
    });
    const empty = [{ PK: "SYSTEM", SK: "SCHEMA", entityType: "SYSTEM", schemaVersion: 1, boardVersion: 1 }];
    const back = planSplitRollback(splitItems, empty, { source: "test", now: Date.now(), ...boardRules });
    assert.equal(back.changes.ROOM.added, 1);
    assert.equal(back.changes.GAME_SCORE.added, 3);
    assert.equal(back.changes.GAME_PLAY.added, 3);
    assert.ok(!JSON.stringify(back.puts).includes(message));
  } finally {
    try {
      await app?.close();
      await parallel([...written.values()], item => doc.send(new DeleteCommand(item)));
    } finally {
      raw.destroy();
    }
  }
});
