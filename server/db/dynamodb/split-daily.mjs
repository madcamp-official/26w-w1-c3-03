import { GetCommand, PutCommand, QueryCommand, ScanCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { conflict } from "./client.mjs";

export function createSplitDaily(client, { wordsTable, playsTable }) {
  if (!wordsTable || !playsTable || wordsTable === playsTable) throw new Error("Distinct daily tables are required");
  const get = async (table, key) =>
    (await client.send(new GetCommand({ TableName: table, Key: key, ConsistentRead: true }))).Item;
  const attempt = async action => {
    try { await action(); return true; }
    catch (error) { if (conflict(error)) return false; throw error; }
  };
  const accountKey = username => "ACCOUNT#" + username.toLowerCase();
  const word = async day => (await get(wordsTable, { day }))?.word;
  async function rows(command, args) {
    const items = [];
    let cursor;
    do {
      const response = await client.send(new command({ ...args, ConsistentRead: true, ExclusiveStartKey: cursor }));
      items.push(...(response.Items ?? []));
      if (items.length > 20000) throw new Error("Daily query budget exceeded");
      cursor = response.LastEvaluatedKey;
    } while (cursor);
    return items;
  }
  const put = item => ({ Put: { TableName: playsTable, Item: item,
    ConditionExpression: "attribute_not_exists(#day)",
    ExpressionAttributeNames: { "#day": "day" } } });
  const link = (day, username, browser) => put({ day, browser: accountKey(username), linkedBrowser: browser });
  return {
    word,
    async recentWords(day, count) {
      const words = await rows(ScanCommand, { TableName: wordsTable });
      return words.filter(item => item.day < day).sort((a, b) => b.day.localeCompare(a.day))
        .slice(0, count).map(item => item.word);
    },
    async saveWord(day, next) {
      await attempt(() => client.send(new PutCommand({ TableName: wordsTable, Item: { day, word: next },
        ConditionExpression: "attribute_not_exists(#day)", ExpressionAttributeNames: { "#day": "day" } })));
      return word(day);
    },
    async play(day, browser, username) {
      const account = username ? await get(playsTable, { day, browser: accountKey(username) }) : null;
      return get(playsTable, { day, browser: account?.linkedBrowser ?? browser });
    },
    async start({ day, browser, username, now }) {
      return attempt(() => client.send(new TransactWriteCommand({ TransactItems: [
        put({ day, browser, username: username ?? null, startedAt: now,
          guessedAt: null, solvedAt: null, guesses: [], version: 1 }),
        ...(username ? [link(day, username, browser)] : []),
      ] })));
    },
    async guess(play, { username, text, solved, now }) {
      const next = { ...play, username: play.username ?? username ?? null,
        guesses: [...play.guesses, text], guessedAt: now, solvedAt: solved ? now : null, version: play.version + 1 };
      const write = { Put: { TableName: playsTable, Item: next,
        ConditionExpression: "#version = :version AND attribute_exists(#day)",
        ExpressionAttributeNames: { "#version": "version", "#day": "day" },
        ExpressionAttributeValues: { ":version": play.version } } };
      return attempt(() => client.send(new TransactWriteCommand({ TransactItems: [
        write, ...(!play.username && username ? [link(play.day, username, play.browser)] : []),
      ] })));
    },
    async solved(day) {
      const plays = await rows(QueryCommand, { TableName: playsTable,
        KeyConditionExpression: "#day = :day", ExpressionAttributeNames: { "#day": "day" },
        ExpressionAttributeValues: { ":day": day } });
      return plays.filter(play => Array.isArray(play.guesses) && play.solvedAt != null)
        .sort((a, b) => a.solvedAt - b.solvedAt || a.browser.localeCompare(b.browser))
        .map(({ guesses, ...play }) => ({ ...play, tries: guesses.length }));
    },
  };
}
