import { BatchGetCommand, GetCommand, PutCommand, QueryCommand, ScanCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { parallel, retry } from "./client.mjs";

export function createSplitDaily(client, { wordsTable, playsTable, administratorsTable }) {
  if (!wordsTable || !playsTable || wordsTable === playsTable) throw new Error("Distinct daily tables are required");
  const get = async (table, key) =>
    (await client.send(new GetCommand({ TableName: table, Key: key, ConsistentRead: true }))).Item;
  const attempt = action => retry(async () => {
    try { await action(); return true; }
    catch (error) {
      if (error.name === "ConditionalCheckFailedException" ||
          error.CancellationReasons?.some(reason => reason.Code === "ConditionalCheckFailed")) return false;
      throw error;
    }
  });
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

  // Save only if the play is unchanged since it was read. A newly attached account gets its link in the same transaction.
  function save(play, changes) {
    const username = play.username ?? changes.username ?? null;
    const write = { Put: { TableName: playsTable, Item: { ...play, ...changes, username, version: play.version + 1 },
      ConditionExpression: "#version = :version AND attribute_exists(#day)",
      ExpressionAttributeNames: { "#version": "version", "#day": "day" },
      ExpressionAttributeValues: { ":version": play.version } } };
    return attempt(() => client.send(new TransactWriteCommand({ TransactItems: [
      write, ...(!play.username && username ? [link(play.day, username, play.browser)] : []),
    ] })));
  }

  async function administrators(plays) {
    const names = [...new Set(plays.flatMap(play => play.username ? [play.username.toLowerCase()] : []))];
    if (!names.length) return new Set();
    if (!administratorsTable) throw new Error("Administrator table is required for daily participation");
    const chunks = Array.from({ length: Math.ceil(names.length / 100) }, (_, i) => names.slice(i * 100, (i + 1) * 100));
    const admins = new Set();
    await parallel(chunks, async chunk => {
      let request = { [administratorsTable]: { Keys: chunk.map(username => ({ username })), ConsistentRead: true } };
      for (let attempt = 0;; attempt++) {
        const result = await client.send(new BatchGetCommand({ RequestItems: request }));
        for (const item of result.Responses?.[administratorsTable] ?? []) admins.add(item.username);
        request = result.UnprocessedKeys;
        if (!request?.[administratorsTable]?.Keys?.length) return;
        if (attempt >= 5) throw new Error("Daily administrator lookup incomplete");
        await new Promise(resolve => setTimeout(resolve, 20 * 2 ** attempt));
      }
    }, 3);
    return admins;
  }
  return {
    word,
    async recentWords(day, count) {
      const words = await rows(ScanCommand, { TableName: wordsTable,
        FilterExpression: "#day < :day", ExpressionAttributeNames: { "#day": "day" },
        ExpressionAttributeValues: { ":day": day } });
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
      if (play.solvedAt != null || play.guesses.includes(text)) return false;
      return save(play, { username, guesses: [...play.guesses, text], guessedAt: now, solvedAt: solved ? now : null });
    },
    // Attach an account to a solved guest play. The link fails if that account already has a play today.
    async claim(play, username) {
      if (!username || play.username || play.solvedAt == null) return false;
      return save(play, { username });
    },
    // Name a solved guest play for the ranking. The first name stays.
    async name(play, name) {
      if (play.username || play.name || play.solvedAt == null) return false;
      return save(play, { name });
    },
    async plays(day) {
      const rowsForDay = await rows(QueryCommand, { TableName: playsTable,
        KeyConditionExpression: "#day = :day", ExpressionAttributeNames: { "#day": "day" },
        ExpressionAttributeValues: { ":day": day } });
      const plays = rowsForDay.filter(play => Array.isArray(play.guesses));
      const admins = await administrators(plays);
      return plays.filter(play => !play.username || !admins.has(play.username.toLowerCase()))
        .sort((a, b) => (a.solvedAt ?? Infinity) - (b.solvedAt ?? Infinity) ||
          (a.browser < b.browser ? -1 : a.browser > b.browser ? 1 : 0))
        .map(({ guesses, ...play }) => ({ ...play, tries: guesses.length }));
    },
  };
}
