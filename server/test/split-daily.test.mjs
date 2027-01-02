import assert from "node:assert/strict";
import { test } from "node:test";
import { BatchGetCommand, GetCommand, QueryCommand, ScanCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { createSplitDaily } from "../db/dynamodb/split-daily.mjs";

test("daily account start reserves play and account link together", async () => {
  const calls = [];
  const client = { async send(command) { calls.push(command); return {}; } };
  const daily = createSplitDaily(client, { wordsTable: "words", playsTable: "plays" });
  assert.equal(await daily.start({ day: "2027-01-02", browser: "hash", username: "User", now: 100 }), true);
  assert.ok(calls[0] instanceof TransactWriteCommand);
  assert.equal(calls[0].input.TransactItems[1].Put.Item.browser, "ACCOUNT#user");
});

test("daily play follows account links and counts unsolved players while excluding administrators", async () => {
  let batches = 0;
  const client = { async send(command) {
    if (command instanceof GetCommand) return command.input.Key.browser === "ACCOUNT#user"
      ? { Item: { linkedBrowser: "hash" } }
      : { Item: { day: "2027-01-02", browser: "hash", guesses: ["a"], solvedAt: 200 } };
    if (command instanceof QueryCommand) return { Items: [
      { browser: "ACCOUNT#user", linkedBrowser: "hash" },
      { browser: "admin", username: "Operator", guesses: ["z"], solvedAt: 100 },
      { browser: "later", guesses: [], solvedAt: null },
      { browser: "hash", guesses: ["a"], solvedAt: 200 },
    ] };
    if (command instanceof BatchGetCommand) {
      assert.deepEqual(command.input.RequestItems.admin.Keys, [{ username: "operator" }]);
      return ++batches === 1 ? { UnprocessedKeys: command.input.RequestItems }
        : { Responses: { admin: [{ username: "operator" }] } };
    }
    if (command instanceof ScanCommand) return { Items: [
      { day: "2027-01-01", word: "old" }, { day: "2027-01-02", word: "today" },
    ] };
    throw new Error("Unexpected command");
  } };
  const daily = createSplitDaily(client, { wordsTable: "words", playsTable: "plays", administratorsTable: "admin" });
  assert.equal((await daily.play("2027-01-02", "other", "User")).browser, "hash");
  assert.deepEqual((await daily.plays("2027-01-02")).map(play => [play.browser, play.tries]), [["hash", 1], ["later", 0]]);
  assert.deepEqual(await daily.recentWords("2027-01-02", 2), ["old"]);
});

test("a solved guest play is named once under the version it was read with", async () => {
  const calls = [];
  const client = { async send(command) { calls.push(command); return {}; } };
  const daily = createSplitDaily(client, { wordsTable: "words", playsTable: "plays" });
  const play = { day: "2027-01-02", browser: "hash", username: null, guesses: ["a"], solvedAt: 200, version: 2 };
  for (const change of [{ username: "User" }, { name: "Cat" }, { solvedAt: null }]) {
    assert.equal(await daily.name({ ...play, ...change }, "Other"), false);
  }
  assert.equal(calls.length, 0);
  assert.equal(await daily.name(play, "Cat"), true);
  const [{ Put }, ...rest] = calls[0].input.TransactItems;
  assert.deepEqual([Put.Item.name, Put.Item.version, Put.ExpressionAttributeValues[":version"], rest], ["Cat", 3, 2, []]);
});
