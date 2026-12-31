import { createChatStore, DEFAULT_DB_PATH } from "./store.mjs";

const databasePath = process.env.DB_PATH ?? DEFAULT_DB_PATH;
const store = createChatStore({ databasePath });
if (store.database) {
  console.log(`SQLite schema ready: ${databasePath}`);
  store.close();
} else {
  process.exitCode = 1;
}
