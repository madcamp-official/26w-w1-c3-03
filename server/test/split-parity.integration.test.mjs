import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import { withAuth } from "../auth.mjs";
import catalog from "../catalog.json" with { type: "json" };
import { toJamo } from "../games/jamo.mjs";
import { words } from "../games/words.mjs";
import { createSplitAccounts } from "../db/dynamodb/split-accounts.mjs";
import { createSplitAchievements } from "../db/dynamodb/split-achievements.mjs";
import { createSplitAdmin } from "../db/dynamodb/split-admin.mjs";
import { createSplitAlbum } from "../db/dynamodb/split-album.mjs";
import { createSplitBoard } from "../db/dynamodb/split-board.mjs";
import { dayOf, parallel } from "../db/dynamodb/model.mjs";
import { createSplitDaily } from "../db/dynamodb/split-daily.mjs";
import { sqliteTables } from "../db/dynamodb/sqlite-table-schema.mjs";

test("split repositories keep the current HTTP contracts on development DynamoDB", {
  skip: process.env.SPLIT_PARITY_INTEGRATION !== "1", timeout: 180000,
}, async () => {
  const names = Object.fromEntries(Object.keys(sqliteTables).map(name => [name, "flowcat-" + name.replaceAll("_", "-") + "-dev"]));
  const schema = new Map(Object.entries(names).map(([logical, table]) => [table, sqliteTables[logical]]));
  const raw = new DynamoDBClient({ profile: "flowcat", region: "ap-southeast-2" });
  const doc = DynamoDBDocumentClient.from(raw, { marshallOptions: { removeUndefinedValues: true } });
  const written = new Map();
  const scope = "TEST#" + randomUUID() + "#";
  const sequenceKey = scope + "SEQUENCE";

  function physical(table, item) {
    if (!item) return item;
    if (table === names.board_entries && item.id === "SYSTEM#SEQUENCE") return { ...item, id: sequenceKey };
    if (table === names.daily_words || table === names.daily_plays) return { ...item, day: scope + item.day };
    return item;
  }
  const logical = (table, item) => item?.day?.startsWith(scope) && [names.daily_words, names.daily_plays].includes(table)
    ? { ...item, day: item.day.slice(scope.length) } : item;
  function track(TableName, item) {
    const Key = Object.fromEntries(schema.get(TableName).map(name => [name, item[name]]));
    written.set(JSON.stringify([TableName, Key]), { TableName, Key });
  }
  const client = { async send(command) {
    const input = command.input, table = input.TableName;
    const request = { ...input };
    if (input.Key) request.Key = physical(table, input.Key);
    if (input.Item) request.Item = physical(table, input.Item);
    if (input.TransactItems) request.TransactItems = input.TransactItems.map(item => {
      const [type, op] = Object.entries(item)[0];
      const property = op.Item ? "Item" : "Key";
      return { [type]: { ...op, [property]: physical(op.TableName, op[property]) } };
    });
    if (input.ExpressionAttributeValues?.[":day"] && [names.daily_words, names.daily_plays].includes(table)) {
      request.ExpressionAttributeValues = { ...input.ExpressionAttributeValues, ":day": scope + input.ExpressionAttributeValues[":day"] };
    }
    if (table === names.daily_words && input.FilterExpression) {
      request.FilterExpression += " AND begins_with(#day, :scope)";
      request.ExpressionAttributeValues[":scope"] = scope;
    }
    const result = await doc.send(new command.constructor(request));
    if (request.Item) track(table, request.Item);
    for (const op of request.TransactItems ?? []) {
      if (op.Put) track(op.Put.TableName, op.Put.Item);
    }
    if (result.Item) result.Item = logical(table, result.Item);
    if (result.Items) result.Items = result.Items.map(item => logical(table, item));
    return result;
  } };

  const accountTables = { accountsTable: names.accounts, activityTable: names.account_activity,
    sessionsTable: names.sessions, administratorsTable: names.administrators };
  const accounts = createSplitAccounts(client, accountTables);
  const admin = createSplitAdmin(client, { ...accountTables, adminEventsTable: names.admin_events });
  const album = createSplitAlbum(client, { ...accountTables, albumsTable: names.cat_album,
    encountersTable: names.album_encounters, importsTable: names.album_imports, size: catalog.cats.length });
  const achievements = createSplitAchievements(client, { ...accountTables, countsTable: names.achievement_counts,
    secretsTable: names.achievement_secrets });
  const board = createSplitBoard(client, { entriesTable: names.board_entries, reactionsTable: names.board_reactions,
    photosTable: names.board_photos, replyTargetsTable: names.board_reply_targets });
  const daily = createSplitDaily(client, { wordsTable: names.daily_words, playsTable: names.daily_plays,
    administratorsTable: names.administrators });
  const db = { driver: "dynamodb", accounts, ...album, ...achievements, board, daily };
  const health = { attach() {}, record(area, operation, error) { failures.push({ area, operation, name: error?.name, message: error?.message }); } };
  const failures = [];
  const server = createServer(withAuth(db, (_, res) => res.end(), () => ({}), health));
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const seed = { id: sequenceKey, next: randomInt(2 ** 43, 2 ** 46) };
    await doc.send(new PutCommand({ TableName: names.board_entries, Item: seed, ConditionExpression: "attribute_not_exists(id)" }));
    track(names.board_entries, seed);

    const credentials = prefix => ({ username: prefix + randomBytes(6).toString("hex"), password: "test-only-password" });
    const user = credentials("Member"), operator = credentials("Admin");
    const boardCookie = "flow_board=" + randomBytes(24).toString("hex");
    const dailyCookie = () => "flow_daily=" + randomBytes(24).toString("hex");
    async function http(path, cookie = "", payload) {
      const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/auth/" + path, {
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
    await admin.updateAdmin("server CLI", "grant", operator.username);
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
    const [a, b] = [randomUUID(), randomUUID()];
    const reactions = await Promise.all([reaction(a), reaction(b)]);
    assert.deepEqual(reactions.map(item => item.reactions.heart).sort(), [1, 2]);
    assert.equal((await reaction(a, false)).reactions.heart, 1);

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
    assert.equal((await http("daily", memberDaily)).data.started, 2);
    assert.equal((await http("daily", memberDaily, guess(wrong))).data.play.guesses.length, 1);
    await new Promise(resolve => setTimeout(resolve, 750));
    assert.equal((await http("daily", memberDaily, guess(wrong))).data.play.guesses.length, 1);
    const adminPlay = (await http("daily", adminDaily, guess(toJamo(today)))).data;
    assert.deepEqual([adminPlay.admin, adminPlay.total, adminPlay.started, adminPlay.play.result.rank], [true, 0, 2, null]);
    const ranked = (await http("daily", guestDaily, guess(toJamo(today)))).data;
    assert.deepEqual([ranked.started, ranked.total, ranked.ranking[0].rank], [2, 1, 1]);

    const profile = await accounts.find(registered);
    const sessionHash = randomBytes(32).toString("hex"), now = Date.now();
    await Promise.all([
      accounts.login(profile, profile.password_hash, sessionHash, now + 60000, undefined, now),
      admin.updateAdmin("server CLI", "revoke", registered),
    ]);
    assert.equal(await accounts.session(sessionHash, Date.now()), null);
    assert.equal((await http("me", member.cookie)).data.username, null);
    assert.equal((await http("me", otherSession.cookie)).data.username, null);
    assert.deepEqual(failures, []);
  } finally {
    try {
      const done = once(server, "close");
      server.close();
      await done;
      await parallel([...written.values()], item => doc.send(new DeleteCommand(item)));
    } finally {
      raw.destroy();
    }
  }
});
