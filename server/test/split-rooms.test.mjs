import assert from "node:assert/strict";
import { test } from "node:test";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { createSplitRooms } from "../db/dynamodb/split-rooms.mjs";

test("split rooms atomically save the room and both participants", async () => {
  const calls = [];
  const client = { async send(command) { calls.push(command); return {}; } };
  const rooms = createSplitRooms(client, { roomsTable: "rooms", participantsTable: "participants" });
  const room = { id: "room-1", startedAt: 100, participants: [
    { socketId: "a", nickname: "A", clientIdHash: "hash-a" },
    { socketId: "b", nickname: "B", clientIdHash: "hash-b" },
  ] };
  const record = await rooms.saveRoom(room);
  assert.ok(calls[0] instanceof TransactWriteCommand);
  assert.equal(calls[0].input.TransactItems.length, 3);
  assert.equal(record.participantIds.size, 2);
  assert.equal(calls[0].input.TransactItems[0].Put.Item.message_count, 0);
  assert.ok(calls[0].input.TransactItems.slice(1).every(item => item.Put.Item.room_id === room.id));

  room.databaseRecord = record;
  const sentAt = Date.parse("2027-01-02T00:00:00+09:00");
  await rooms.countMessage(room, sentAt, "other");
  await rooms.countMessage(room, sentAt, "a");
  await rooms.endRoom(room, 200);
  assert.ok(calls[1] instanceof TransactWriteCommand);
  const [participant, total, daily] = calls[1].input.TransactItems;
  assert.equal(participant.ConditionCheck.Key.id, record.participantIds.get("a"));
  assert.equal(total.Update.ConditionExpression, "#status = :active");
  assert.match(daily.Update.Key.id, /^METRIC#MESSAGES#2027-01-02#\d{2}$/);
  assert.equal(calls[2].input.ExpressionAttributeValues[":end"], 200);
  assert.equal(JSON.stringify(calls).includes("MESSAGE#"), false);
});
