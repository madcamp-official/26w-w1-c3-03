import { BatchGetCommand } from "@aws-sdk/lib-dynamodb";
import { parallel } from "./client.mjs";

// Return the lowercase usernames that are administrators. Daily plays and game rankings leave them out.
export async function findAdministrators(client, table, usernames) {
  const names = [...new Set(usernames.map(username => username.toLowerCase()))];
  if (!names.length) return new Set();
  if (!table) throw new Error("Administrator table is required");
  const chunks = Array.from({ length: Math.ceil(names.length / 100) }, (_, i) => names.slice(i * 100, (i + 1) * 100));
  const admins = new Set();
  await parallel(chunks, async chunk => {
    let request = { [table]: { Keys: chunk.map(username => ({ username })), ConsistentRead: true } };
    for (let attempt = 0;; attempt++) {
      const result = await client.send(new BatchGetCommand({ RequestItems: request }));
      for (const item of result.Responses?.[table] ?? []) admins.add(item.username);
      request = result.UnprocessedKeys;
      if (!request?.[table]?.Keys?.length) return;
      if (attempt >= 5) throw new Error("Administrator lookup incomplete");
      await new Promise(resolve => setTimeout(resolve, 20 * 2 ** attempt));
    }
  }, 3);
  return admins;
}
