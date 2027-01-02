import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { BatchWriteCommand, GetCommand, PutCommand, ScanCommand, TransactWriteCommand, UpdateCommand,
  DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { withAuth } from "../auth.mjs";
import { createSplitAccounts } from "../db/dynamodb/split-accounts.mjs";
import { createSplitAdmin } from "../db/dynamodb/split-admin.mjs";
import { dailyMessageKey, splitMessageMetric } from "../db/dynamodb/split-admin-report.mjs";
import { createSplitRooms } from "../db/dynamodb/split-rooms.mjs";

test("split admin HTTP routes, daily totals, log slots and session writes against development DynamoDB", {
  skip: process.env.SPLIT_ADMIN_INTEGRATION !== "1", timeout: 180000,
}, async () => {
  const table = name => "flowcat-" + name + "-dev";
  const tables = {
    accountsTable: table("accounts"), activityTable: table("account-activity"),
    sessionsTable: table("sessions"), administratorsTable: table("administrators"),
    adminEventsTable: table("admin-events"), roomsTable: table("rooms"),
    participantsTable: table("participants"), clientErrorsTable: table("client-errors"),
    albumErrorDetailsTable: table("album-error-details"), serverEventsTable: table("server-events"),
  };
  const raw = new DynamoDBClient({ profile: "flowcat", region: "ap-southeast-2" });
  const doc = DynamoDBDocumentClient.from(raw, { marshallOptions: { removeUndefinedValues: true } });
  const scope = "TEST#" + randomUUID() + "#";
  const prefixTables = new Map([
    [tables.clientErrorsTable, "id"], [tables.albumErrorDetailsTable, "error_id"], [tables.serverEventsTable, "id"],
  ]);
  const tracked = new Map();
  const keyName = name => ({ [tables.accountsTable]: "username", [tables.activityTable]: "username",
    [tables.administratorsTable]: "username", [tables.sessionsTable]: "token_hash",
    [tables.albumErrorDetailsTable]: "error_id" })[name] ?? "id";
  function scoped(op, track = false) {
    const key = keyName(op.TableName), property = op.Item ? "Item" : "Key";
    const original = op[property];
    const value = prefixTables.has(op.TableName) ? scope + original[key] : original[key];
    const result = { ...op, [property]: { ...original, [key]: value } };
    if (track) tracked.set(JSON.stringify([op.TableName, value]), [op.TableName, { [key]: value }]);
    return result;
  }
  // Scope reserved log keys so the sequence and slot writes cannot replace another test's data.
  const client = { async send(command) {
    const input = command.input;
    if (command instanceof ScanCommand && prefixTables.has(input.TableName)) {
      const key = keyName(input.TableName);
      const result = await doc.send(new ScanCommand({ ...input,
        FilterExpression: (input.FilterExpression ? "(" + input.FilterExpression + ") AND " : "") + "begins_with(#id, :scope)",
        ExpressionAttributeNames: { ...input.ExpressionAttributeNames, "#id": key },
        ExpressionAttributeValues: { ...input.ExpressionAttributeValues, ":scope": scope },
      }));
      return { ...result, Items: result.Items.map(item => ({ ...item, [key]: item[key].slice(scope.length) })) };
    }
    if (command instanceof GetCommand) return doc.send(new GetCommand(scoped(input)));
    if (command instanceof UpdateCommand) return doc.send(new UpdateCommand(scoped(input, true)));
    if (command instanceof TransactWriteCommand) {
      const TransactItems = input.TransactItems.map(operation => {
        const [type, op] = Object.entries(operation)[0];
        return { [type]: scoped(op, type !== "ConditionCheck") };
      });
      return doc.send(new TransactWriteCommand({ ...input, TransactItems }));
    }
    return doc.send(command);
  } };
  const accounts = createSplitAccounts(client, tables);
  const admin = createSplitAdmin(client, tables);
  const rooms = createSplitRooms(client, tables);
  const db = { ...admin, accounts, driver: "dynamodb" };
  const server = createServer(withAuth(db, (_, res) => res.end(), () => ({ online: 0, waiting: 0, rooms: 0 })));
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port;
    async function req(path, body, cookie = "") {
      const response = await fetch(base + path, {
        method: body ? "POST" : "GET",
        headers: { cookie, ...(body && { "Content-Type": "application/json", "X-Flow-Admin": "1" }) },
        body: body && JSON.stringify(body),
      });
      return { status: response.status, body: response.status === 204 ? null : await response.json(),
        cookie: response.headers.get("set-cookie")?.split(";")[0] };
    }
    const auth = (action, body, cookie) => req("/api/auth/" + action, body, cookie);
    const creds = prefix => ({ username: prefix + randomUUID().slice(0, 12).replaceAll("-", ""), password: "only-for-test-123" });
    const owner = creds("Adm"), member = creds("Mem");
    for (const user of [owner, member]) assert.equal((await auth("signup", user)).status, 201);
    const grant = await admin.updateAdmin("server CLI", "grant", owner.username);
    assert.deepEqual(grant, { removed: 0 });
    const operator = await auth("login", owner), visitor = await auth("login", member);
    assert.equal(operator.status, 200);
    assert.equal(visitor.status, 200);
    const stats = await auth("admin/stats?filter=active&q=" + member.username, null, operator.cookie);
    assert.deepEqual(stats.body.members, [{ username: member.username, admin: 0 }]);
    assert.equal((await auth("admin/stats", null, visitor.cookie)).status, 403);

    assert.deepEqual((await auth("admin/revoke", { username: member.username }, operator.cookie)).body, { removed: 1 });
    assert.equal((await auth("me", null, visitor.cookie)).body.username, null);

    const incident = { kind: "album", retry: true, build: null, line: 0, column: 0,
      album: { operation: "meet", status: 503, retries: 2, reason: "http" } };
    assert.equal((await req("/api/client-errors", incident)).status, 204);
    assert.equal((await req("/api/client-errors", { ...incident, kind: "script", album: undefined })).status, 204);
    const errors = await auth("admin/dashboard?view=errors", null, operator.cookie);
    assert.equal(errors.status, 200);
    assert.deepEqual(errors.body.errors.map(error => [error.kind, error.operation]), [["script", null], ["album", "meet"]]);
    assert.equal(errors.body.errors[1].retries, 2);
    await admin.recordServer({ created_at: Date.now(), area: "db", operation: "test", code: "TEST" });
    assert.equal((await admin.healthSnapshot()).failures[0].code, "TEST");

    // Seed a historical single-table daily total, then add a live count after midnight.
    const midnight = Date.parse("2001-04-05T00:00:00+09:00");
    const room = { id: randomUUID(), startedAt: midnight - 1000, participants: [
      { socketId: "a", nickname: "A", clientIdHash: "a".repeat(64) },
      { socketId: "b", nickname: "B", clientIdHash: "b".repeat(64) },
    ] };
    const metric = dailyMessageKey(midnight, room.id);
    const seed = splitMessageMetric({ PK: "METRIC#" + metric.slice("METRIC#MESSAGES#".length),
      SK: "COUNTS", entityType: "METRIC", messages: 5 });
    await doc.send(new PutCommand({ TableName: tables.roomsTable, Item: seed,
      ConditionExpression: "attribute_not_exists(id)" }));
    tracked.set(JSON.stringify([tables.roomsTable, metric]), [tables.roomsTable, { id: metric }]);
    room.databaseRecord = await rooms.saveRoom(room);
    await rooms.countMessage(room, midnight, "a");
    await rooms.endRoom(room, midnight + 1000);
    await assert.rejects(rooms.countMessage(room, midnight, "a"), { name: "TransactionCanceledException" });
    const report = await admin.report(midnight + 2000, 7);
    assert.equal(report.hours[23], 1);
    assert.deepEqual(report.series.at(-2), {
      date: "2001-04-04", rooms: 1, messages: 0, signups: 0, completed: 1, duration: 2000, participants: 2,
    });
    assert.equal(report.series.at(-1).messages, 6);
    assert.equal((await client.send(new GetCommand({ TableName: tables.roomsTable, Key: { id: room.id } }))).Item.message_count, 1);

    const next = "changed-only-for-test-123";
    assert.deepEqual((await auth("admin/password", { current: owner.password, next }, operator.cookie)).body, { removed: 1 });
    assert.equal((await auth("admin/stats", null, operator.cookie)).status, 401);
    assert.equal((await auth("login", owner)).status, 401);
    const current = await auth("login", { ...owner, password: next });
    assert.equal(current.status, 200);
    const security = await auth("admin/dashboard?view=security", null, current.cookie);
    assert.deepEqual(security.body.events.filter(event => [owner.username, member.username].includes(event.target))
      .map(event => event.action), ["password", "revoke", "grant"]);
    assert.deepEqual(await admin.updateAdmin("server CLI", "demote", owner.username), { removed: 1 });
    assert.equal((await auth("admin/stats", null, current.cookie)).status, 401);
  } finally {
    try {
      const done = once(server, "close");
      server.close();
      await done;
      const pending = [...tracked.values()];
      for (let i = 0; i < pending.length; i += 25) {
        let RequestItems = Object.groupBy(pending.slice(i, i + 25), ([name]) => name);
        for (const name of Object.keys(RequestItems)) RequestItems[name] = RequestItems[name].map(([, Key]) => ({ DeleteRequest: { Key } }));
        for (let attempt = 0; Object.keys(RequestItems).length; attempt++) {
          assert.ok(attempt < 6, "test keys were not cleaned up");
          ({ UnprocessedItems: RequestItems } = await doc.send(new BatchWriteCommand({ RequestItems })));
          if (Object.keys(RequestItems).length) await new Promise(resolve => setTimeout(resolve, 20 * 2 ** attempt));
        }
      }
    } finally {
      raw.destroy();
    }
  }
});
