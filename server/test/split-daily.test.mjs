import assert from "node:assert/strict";
import { test } from "node:test";
import { GetCommand, QueryCommand, ScanCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { createSplitDaily } from "../db/dynamodb/split-daily.mjs";

test("daily account start reserves play and account link together", async () => {
  const calls = [];
  const client = { async send(command) { calls.push(command); return {}; } };
  const daily = createSplitDaily(client, { wordsTable: "words", playsTable: "plays" });
  assert.equal(await daily.start({ day: "2027-01-02", browser: "hash", username: "User", now: 100 }), true);
  assert.ok(calls[0] instanceof TransactWriteCommand);
  assert.equal(calls[0].input.TransactItems[1].Put.Item.browser, "ACCOUNT#user");
});

test("daily play follows account link and rankings exclude reservation items", async () => {
  const client = { async send(command) {
    if (command instanceof GetCommand) return command.input.Key.browser === "ACCOUNT#user"
      ? { Item: { linkedBrowser: "hash" } }
      : { Item: { day: "2027-01-02", browser: "hash", guesses: ["a"], solvedAt: 200 } };
    if (command instanceof QueryCommand) return { Items: [
      { browser: "ACCOUNT#user", linkedBrowser: "hash" },
      { browser: "hash", guesses: ["a"], solvedAt: 200 },
    ] };
    if (command instanceof ScanCommand) return { Items: [
      { day: "2027-01-01", word: "old" }, { day: "2027-01-02", word: "today" },
    ] };
    throw new Error("Unexpected command");
  } };
  const daily = createSplitDaily(client, { wordsTable: "words", playsTable: "plays" });
  assert.equal((await daily.play("2027-01-02", "other", "User")).browser, "hash");
  assert.equal((await daily.solved("2027-01-02")).length, 1);
  assert.deepEqual(await daily.recentWords("2027-01-02", 2), ["old"]);
});
