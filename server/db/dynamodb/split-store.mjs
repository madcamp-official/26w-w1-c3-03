import { randomUUID } from "node:crypto";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import catalog from "../../catalog.json" with { type: "json" };
import { createSplitAccounts } from "./split-accounts.mjs";
import { createSplitAchievements } from "./split-achievements.mjs";
import { createSplitAdmin } from "./split-admin.mjs";
import { createSplitAlbum } from "./split-album.mjs";
import { createSplitBoard } from "./split-board.mjs";
import { createSplitDaily } from "./split-daily.mjs";
import { createSplitGamePlays } from "./split-game-plays.mjs";
import { createSplitRanking } from "./split-ranking.mjs";
import { createSplitRooms } from "./split-rooms.mjs";
import { splitDevelopmentTables, splitMigrationMarker, splitProductionTables, validateSplitTable } from "./sqlite-table-schema.mjs";
import { parallel } from "./model.mjs";

export async function createSplitStore({
  region = process.env.AWS_REGION ?? "ap-southeast-2",
  environment = process.env.DYNAMODB_SPLIT_ENV ?? "dev",
  rawClient, client, logger = console, onFailure = () => {},
} = {}) {
  const tables = { dev: splitDevelopmentTables, prod: splitProductionTables }[environment];
  if (region !== "ap-southeast-2" || !tables) {
    throw new Error("Split DynamoDB storage requires ap-southeast-2 and DYNAMODB_SPLIT_ENV dev or prod");
  }
  const raw = rawClient ?? new DynamoDBClient({ region, maxAttempts: 3,
    requestHandler: { connectionTimeout: 3000, requestTimeout: 10000, throwOnRequestTimeout: true },
  });
  const doc = client ?? DynamoDBDocumentClient.from(raw, { marshallOptions: { removeUndefinedValues: true } });
  const storage = { send: command => doc.send(command, { abortSignal: AbortSignal.timeout(20000) }) };
  const probe = async () => {
    try {
      await storage.send(new GetCommand({ TableName: tables.rooms, Key: { id: "SYSTEM#HEALTH" },
        ConsistentRead: true, ProjectionExpression: "id" }));
      return true;
    } catch { return false; }
  };
  try {
    const failures = await parallel(Object.keys(tables), async name => {
      try { await validateSplitTable(raw, name, tables); }
      catch (error) { return error; }
    });
    const bad = failures.find(Boolean);
    if (bad) throw bad;
    if (!await probe()) throw new Error("Unable to read the split DynamoDB tables");
    if (environment === "prod") {
      const { Item } = await storage.send(new GetCommand({ TableName: tables.rooms, Key: { ...splitMigrationMarker }, ConsistentRead: true }));
      if (Item?.status !== "COMPLETE" || Item.source !== "flowcat-chat-prod") {
        throw new Error("Split DynamoDB production migration is not complete");
      }
    }
  } catch (error) {
    raw.destroy();
    throw error;
  }

  const identity = { accountsTable: tables.accounts, activityTable: tables.account_activity,
    sessionsTable: tables.sessions, administratorsTable: tables.administrators };
  const chat = { roomsTable: tables.rooms, participantsTable: tables.participants };
  const accounts = createSplitAccounts(storage, identity);
  const { syncAlbum, load: readAlbum } = createSplitAlbum(storage, { ...identity, size: catalog.cats.length, albumsTable: tables.cat_album,
    encountersTable: tables.album_encounters, importsTable: tables.album_imports });
  const { syncAchievements, readAchievements } = createSplitAchievements(storage, { ...identity, countsTable: tables.achievement_counts,
    secretsTable: tables.achievement_secrets });
  const admin = createSplitAdmin(storage, { ...identity, ...chat, adminEventsTable: tables.admin_events,
    clientErrorsTable: tables.client_errors, albumErrorDetailsTable: tables.album_error_details,
    serverEventsTable: tables.server_events });
  const board = createSplitBoard(storage, { ...identity, adminEventsTable: tables.admin_events,
    entriesTable: tables.board_entries, reactionsTable: tables.board_reactions,
    photosTable: tables.board_photos, replyTargetsTable: tables.board_reply_targets });
  const daily = createSplitDaily(storage, { wordsTable: tables.daily_words, playsTable: tables.daily_plays,
    administratorsTable: tables.administrators });
  const ranking = createSplitRanking(storage, { scoresTable: tables.game_scores, administratorsTable: tables.administrators });
  const gamePlays = createSplitGamePlays(storage, { playsTable: tables.game_plays });
  const rooms = createSplitRooms(storage, chat);

  // The existing HTTP and Socket.IO paths use this driver field to dispatch async writes.
  const usageKey = owner => owner
    ? { TableName: tables.account_activity, Key: {username:owner.toLowerCase()} }
    : { TableName: tables.rooms, Key: {id:"SYSTEM#GAME_TOTALS"} };
  async function readUsage(owner) {
    const {Item} = await storage.send(new GetCommand({ ...usageKey(owner), ConsistentRead:true }));
    return Item ?? {};
  }
  async function saveUsage(counters) {
    if (!counters.size) return;
    const TransactItems = Array.from(counters, ([owner, values]) => {
      const names = {}, params = {};
      const additions = Object.entries(values).map(([key,n],i) => {
        names["#k"+i] = key;
        params[":v"+i] = n;
        return "#k"+i+" :v"+i;
      });
      return { Update: { ...usageKey(owner), UpdateExpression:"ADD "+additions.join(", "),
        ExpressionAttributeNames:names, ExpressionAttributeValues:params } };
    });
    await storage.send(new TransactWriteCommand({TransactItems, ClientRequestToken:randomUUID()}));
  }
  const database = { readUsage, driver: "dynamodb", accounts, board, daily, ranking, gamePlays, syncAlbum, syncAchievements, readAlbum, readAchievements, ...admin, probe };
  const pending = new Set();
  let closing;
  async function attempt(operation, action) {
    try { return await action(); }
    catch (error) {
      const code = String(error?.name ?? "UNKNOWN").toUpperCase().replace(/[^A-Z0-9_]/g, "").slice(0, 47);
      logger.error("[db] " + operation + " failed (" + code + ")");
      onFailure("db", operation, { code });
      return null;
    }
  }
  function track(task) {
    const settled = attempt("async_write", () => task);
    pending.add(settled);
    void settled.then(() => pending.delete(settled));
    return settled;
  }
  async function drain() {
    while (pending.size) await Promise.all([...pending]);
  }
  return {
    driver: "dynamodb", database, track, drain,
    saveRoom: room => attempt("save_room", () => rooms.saveRoom(room)),
    countMessage: (room, sentAt, socketId) => attempt("count_message", () => rooms.countMessage(room, sentAt, socketId)),
    saveUsage: counters => attempt("usage", () => saveUsage(counters)),
    countGame: play => attempt("count_game", () => gamePlays.count(play)),
    endRoom: (room, endedAt, status) => attempt("end_room", () => rooms.endRoom(room, endedAt, status)),
    close() { return closing ??= drain().finally(() => raw.destroy()); },
  };
}
