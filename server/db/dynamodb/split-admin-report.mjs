import { dayMs, dayOf, shard } from "./model.mjs";

const korea = 9 * 3600000;
export const metricPrefix = "METRIC#MESSAGES#";

export const dailyMessageKey = (time, roomId) => metricPrefix + dayOf(time) + "#" + shard(roomId);

// Used by the split migration to seed the same counters that live chat updates.
export function splitMessageMetric(item) {
  if (item.entityType !== "METRIC" || item.SK !== "COUNTS" || item.messages === undefined) return;
  const key = /^METRIC#(\d{4}-\d{2}-\d{2}#(?:0[0-9]|1[0-5]))$/.exec(item.PK);
  if (!key || !Number.isSafeInteger(item.messages) || item.messages < 0) {
    throw new Error("Invalid source message metric");
  }
  return { id: metricPrefix + key[1], message_count: item.messages };
}

export function createSplitReport(scan, { roomsTable, participantsTable, activityTable }) {
  const cache = new Map();
  return async function report(now, days) {
    const previous = cache.get(days);
    if (previous && dayOf(previous.reportAt) === dayOf(now) &&
        now >= previous.reportAt && now - previous.reportAt < 15000) return previous;
    const start = Math.floor((now + korea) / dayMs) * dayMs - korea - (days - 1) * dayMs;
    const first = dayOf(start), last = dayOf(now);
    const [roomsAndCounts, participants, activity] = await Promise.all([
      scan(roomsTable, {
        ProjectionExpression: "id, started_at, ended_at, message_count",
        FilterExpression: "(started_at BETWEEN :start AND :now) OR (id BETWEEN :first AND :last)",
        ExpressionAttributeValues: { ":start": start, ":now": now,
          ":first": metricPrefix + first + "#00", ":last": metricPrefix + last + "#15" },
      }),
      scan(participantsTable, { ProjectionExpression: "room_id, client_id_hash" }),
      scan(activityTable, {
        ProjectionExpression: "registered_at", FilterExpression: "registered_at BETWEEN :start AND :now",
        ExpressionAttributeValues: { ":start": start, ":now": now },
      }),
    ]);
    const series = Array.from({ length: days }, (_, index) => ({
      date: dayOf(start + index * dayMs), rooms: 0, messages: 0,
      signups: 0, completed: 0, duration: 0, participants: 0,
    }));
    const dates = new Map(series.map(row => [row.date, row]));
    const hours = Array(24).fill(0);
    const roomDates = new Map();
    for (const room of roomsAndCounts) {
      if (room.id.startsWith(metricPrefix)) {
        dates.get(room.id.slice(metricPrefix.length, metricPrefix.length + 10)).messages += room.message_count;
        continue;
      }
      const date = dayOf(room.started_at);
      const row = dates.get(date);
      roomDates.set(room.id, date);
      row.rooms++;
      hours[new Date(room.started_at + korea).getUTCHours()]++;
      if (room.ended_at != null) {
        row.completed++;
        row.duration += room.ended_at - room.started_at;
      }
    }
    const visitors = new Map(series.map(row => [row.date, new Set()]));
    for (const participant of participants) visitors.get(roomDates.get(participant.room_id))?.add(participant.client_id_hash);
    for (const row of series) row.participants = visitors.get(row.date).size;
    for (const item of activity) dates.get(dayOf(item.registered_at)).signups++;
    const result = { series, hours, reportAt: now };
    cache.set(days, result);
    return result;
  };
}
