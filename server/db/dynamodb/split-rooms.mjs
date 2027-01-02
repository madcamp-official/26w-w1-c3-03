import { randomUUID } from "node:crypto";
import { TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { retry } from "./client.mjs";
import { dailyMessageKey } from "./split-admin-report.mjs";

// The caller serializes these operations in the room's persistence queue.
export function createSplitRooms(client, { roomsTable, participantsTable }) {
  if (!roomsTable || !participantsTable || roomsTable === participantsTable) {
    throw new Error("Distinct rooms and participants tables are required");
  }

  async function saveRoom(room) {
    if (room.participants.length !== 2 ||
        new Set(room.participants.map(participant => participant.socketId)).size !== 2 ||
        new Set(room.participants.map(participant => participant.nickname)).size !== 2) {
      throw new Error("A room requires two distinct participants");
    }
    const participantIds = new Map();
    const items = [{ Put: {
      TableName: roomsTable,
      Item: { id: room.id, started_at: room.startedAt, ended_at: null, status: "ACTIVE", message_count: 0 },
      ConditionExpression: "attribute_not_exists(id)",
    } }];
    for (const participant of room.participants) {
      const id = randomUUID();
      participantIds.set(participant.socketId, id);
      items.push({ Put: {
        TableName: participantsTable,
        Item: { id, room_id: room.id, client_id_hash: participant.clientIdHash, nickname: participant.nickname },
        ConditionExpression: "attribute_not_exists(id)",
      } });
    }
    await client.send(new TransactWriteCommand({ TransactItems: items }));
    return { roomId: room.id, participantIds };
  }

  async function countMessage(room, sentAt, socketId) {
    const record = room.databaseRecord;
    const participant = record?.participantIds.get(socketId);
    if (!participant || !Number.isSafeInteger(sentAt) || sentAt < 0) return;
    const id = record.roomId;
    const roomCount = { TableName: roomsTable, Key: { id },
      UpdateExpression: "ADD message_count :one",
      ConditionExpression: "#status = :active",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":one": 1, ":active": "ACTIVE" },
    };
    const dailyCount = { TableName: roomsTable, Key: { id: dailyMessageKey(sentAt, id) },
      UpdateExpression: "ADD message_count :one", ExpressionAttributeValues: { ":one": 1 },
    };
    const token = randomUUID();
    await retry(() => client.send(new TransactWriteCommand({ ClientRequestToken: token, TransactItems: [
      { ConditionCheck: { TableName: participantsTable, Key: { id: participant },
        ConditionExpression: "room_id = :room", ExpressionAttributeValues: { ":room": id } } },
      { Update: roomCount }, { Update: dailyCount },
    ] })));
  }

  async function endRoom(room, endedAt, status = "CLOSED") {
    if (!room.databaseRecord) return;
    if (!["CLOSED", "EXPIRED"].includes(status) || endedAt < room.startedAt) {
      throw new Error("Invalid room ending");
    }
    await client.send(new UpdateCommand({
      TableName: roomsTable,
      Key: { id: room.databaseRecord.roomId },
      UpdateExpression: "SET ended_at = :end, #status = :status",
      ConditionExpression: "#status = :active",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":end": endedAt, ":status": status, ":active": "ACTIVE" },
    }));
  }

  return { saveRoom, countMessage, endRoom };
}
