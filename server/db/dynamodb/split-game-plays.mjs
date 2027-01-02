import { ScanCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { parallel } from "./model.mjs";

// The contract is described in ../gamePlays.mjs.
export function createSplitGamePlays(client, { playsTable }) {
  if (!playsTable) throw new Error("Game plays table is required");
  return {
    count: ({ day, mode, game }) => client.send(new UpdateCommand({ TableName: playsTable,
      Key: { day, mode_game: mode + "#" + game },
      UpdateExpression: "SET #mode = :mode, #game = :game ADD #plays :one",
      ExpressionAttributeNames: { "#mode": "mode", "#game": "game", "#plays": "plays" },
      ExpressionAttributeValues: { ":mode": mode, ":game": game, ":one": 1 } })),
    async list(days) {
      if (days.length > 30) {
        const result = [];
        let cursor;
        do {
          const page = await client.send(new ScanCommand({ TableName:playsTable, ExclusiveStartKey:cursor,
            FilterExpression:"#day BETWEEN :first AND :last", ExpressionAttributeNames:{"#day":"day"},
            ExpressionAttributeValues:{":first":days.at(-1), ":last":days[0]} }));
          for (const {day, mode, game, plays} of page.Items ?? []) result.push({day, mode, game, plays});
          cursor = page.LastEvaluatedKey;
        } while (cursor);
        return result;
      }
      // One day holds at most one item per mode and game, far below the size of a page.
      const pages = await parallel(days, day => client.send(new QueryCommand({ TableName: playsTable, ConsistentRead: true,
        KeyConditionExpression: "#day = :day", ExpressionAttributeNames: { "#day": "day" },
        ExpressionAttributeValues: { ":day": day } })));
      return pages.flatMap(({ Items }, index) => Items.map(({ mode, game, plays }) => ({ day: days[index], mode, game, plays })));
    },
  };
}
