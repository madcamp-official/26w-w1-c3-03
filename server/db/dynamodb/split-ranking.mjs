import { PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { byRank, isTimed } from "../../games/rankingRules.mjs";
import { retry } from "./client.mjs";
import { findAdministrators } from "./split-administrators.mjs";

// The contract is described in ../ranking.mjs.
export function createSplitRanking(client, { scoresTable, administratorsTable }) {
  if (!scoresTable || !administratorsTable) throw new Error("Ranking and administrator tables are required");
  return {
    async save({ game, owner, name, member, score, now }) {
      try {
        await retry(() => client.send(new PutCommand({ TableName: scoresTable,
          Item: { game, owner, name, member, score, createdAt: now },
          ConditionExpression: "attribute_not_exists(#game) OR #score " + (isTimed(game) ? ">" : "<") + " :score",
          ExpressionAttributeNames: { "#game": "game", "#score": "score" },
          ExpressionAttributeValues: { ":score": score } })));
        return true;
      } catch (error) {
        // An equal or better record is already saved.
        if (error.name === "ConditionalCheckFailedException") return false;
        throw error;
      }
    },
    async list(game) {
      const scores = [];
      let cursor;
      do {
        const page = await client.send(new QueryCommand({ TableName: scoresTable, ConsistentRead: true,
          KeyConditionExpression: "#game = :game", ExpressionAttributeNames: { "#game": "game" },
          ExpressionAttributeValues: { ":game": game }, ExclusiveStartKey: cursor }));
        scores.push(...(page.Items ?? []));
        cursor = page.LastEvaluatedKey;
      } while (cursor);
      const admins = await findAdministrators(client, administratorsTable,
        scores.filter(({ member }) => member).map(({ name }) => name));
      return scores.filter(({ member, name }) => !member || !admins.has(name.toLowerCase()))
        .map(({ owner, name, member, score, createdAt }) => ({ owner, name, member, score, createdAt }))
        .sort(byRank(game));
    },
  };
}
