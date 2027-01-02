import { randomUUID } from "node:crypto";
import { createDynamoClient, retry, dayOf, shard, counters } from "./client.mjs";
import { createAccounts } from "./accounts.mjs";
import { createProgress } from "./progress.mjs";
import { createAdmin } from "./admin.mjs";
import { createBoard } from "./board.mjs";
import { createDaily } from "./daily.mjs";
import { createRanking } from "./ranking.mjs";

export async function createDynamoStore({ logger = console, onFailure = () => {}, initialize = false, ...options } = {}) {
  const db = createDynamoClient(options);
  try {
    await db.init();
    const schema = await db.get("SYSTEM", "SCHEMA");
    if (schema && schema.schemaVersion !== 1) throw new Error("Unsupported DynamoDB schema version");
    if(schema&&schema.boardVersion!==1)throw new Error("DynamoDB board migration marker is missing");
    if (!schema) {
      if (!initialize) throw new Error("DynamoDB migration/schema marker is missing");
      await db.transact([db.put("SYSTEM", "SCHEMA", { entityType:"SYSTEM", schemaVersion:1,boardVersion:1 }),
        db.put("BOARD#SYSTEM","SEQUENCE",{entityType:"BOARD_SEQUENCE",next:0})]);
    }
  } catch (error) { db.destroy(); throw error; }
  const account = createAccounts(db), progress = createProgress(db), admin = createAdmin(db);
  const pending = new Set();
  let closing;
  const database = { driver:"dynamodb", accounts:account.accounts, board:createBoard(db), daily:createDaily(db), ranking:createRanking(db), updateAdmin:account.updateAdmin, ...progress, ...admin,
    async probe() { try { const schema=await db.get("SYSTEM","SCHEMA");return schema?.schemaVersion===1&&schema.boardVersion===1; } catch { return false; } },
    async clientError(event) { await admin.appendLog("CLIENT",event); },
    async recordServer(event) { await admin.appendLog("SERVER",event); },
    async healthSnapshot() { return { dbBytes: null, storageType:"dynamodb", failures:await admin.serverErrors() }; },
  };
  function track(promise) {
    const settled = Promise.resolve(promise).catch(error => {
      const code = String(error?.name ?? "UNKNOWN").replace(/[^A-Za-z0-9_]/g,"").slice(0,60);
      logger.error("[db] async write failed ("+code+")");
      return null;
    });
    pending.add(settled);
    settled.finally(()=>pending.delete(settled));
    return settled;
  }
  async function attempt(operation, action) {
    try { return await action(); }
    catch(error) {
      const code = String(error?.name ?? "UNKNOWN").toUpperCase().replace(/[^A-Z0-9_]/g,"").slice(0,47);
      onFailure("db",operation,{code}); logger.error("[db] "+operation+" failed ("+code+")");
      return null;
    }
  }
  return { driver:"dynamodb", database, db, track,
    saveRoom(room) {
      if(room.participants.length!==2 || new Set(room.participants.map(p=>p.socketId)).size!==2 || new Set(room.participants.map(p=>p.nickname)).size!==2) return null;
      const participantIds = new Map(room.participants.map(p => [p.socketId,randomUUID()]));
      return attempt("save_room",()=>retry(async()=>{
        const date=dayOf(room.startedAt), changes=[{day:date,bucket:shard(room.id),fields:{rooms:1,["h"+new Date(room.startedAt+9*3600000).getUTCHours()]:1}}];
        const ops=[db.put("ROOM#"+room.id,"META",{entityType:"ROOM",roomId:room.id,startedAt:room.startedAt,endedAt:null,status:"ACTIVE"})];
        for (const p of room.participants) {
          ops.push(db.put("ROOM#"+room.id,"PARTICIPANT#"+participantIds.get(p.socketId),{
            entityType:"PARTICIPANT",participantId:participantIds.get(p.socketId),clientIdHash:p.clientIdHash,nickname:p.nickname }));
          const bucket=shard(p.clientIdHash), pk="METRIC#"+date+"#"+bucket, sk="VISITOR#"+p.clientIdHash;
          if (!await db.get(pk,sk)) {
            ops.push(db.put(pk,sk,{entityType:"VISITOR"}));
            changes.push({day:date,bucket,fields:{participants:1}});
          }
        }
        await db.transact([...ops,...counters(db,changes)]);
        return {roomId:room.id,participantIds};
      }));
    },
    saveMessage(room,socketId,text,sentAt,record={}) {
      if (!room.databaseRecord) return null;
      if(typeof text!=="string"||!text.trim()||text.length>500||!Number.isSafeInteger(sentAt)||sentAt<0)return null;
      const id=record.id??randomUUID(), seq=record.seq??1, participantId=room.databaseRecord.participantIds.get(socketId);
      if (!participantId) return null;
      return attempt("save_message",()=>db.transact([
        {ConditionCheck:{TableName:db.tableName,Key:db.key("ROOM#"+room.id,"META"),ConditionExpression:"#s=:active",ExpressionAttributeNames:{"#s":"status"},ExpressionAttributeValues:{":active":"ACTIVE"}}},
        {ConditionCheck:{TableName:db.tableName,Key:db.key("ROOM#"+room.id,"PARTICIPANT#"+participantId),ConditionExpression:"attribute_exists(PK)"}},
        db.put("ROOM#"+room.id,"MESSAGE#"+String(seq).padStart(12,"0")+"#"+id,{entityType:"MESSAGE",messageId:id,participantId,text,sentAt}),
        ...counters(db,[{day:dayOf(sentAt),bucket:shard(room.id),fields:{messages:1}}])],id));
    },
    endRoom(room,endedAt,status="CLOSED") {
      if (!room.databaseRecord) return null;
      return attempt("end_room",()=>db.transact([
        db.update("ROOM#"+room.id,"META","SET #s=:s, endedAt=:end",{":s":status,":end":endedAt,":active":"ACTIVE"},"#s=:active",{"#s":"status"}),
        ...counters(db,[{day:dayOf(room.startedAt),bucket:shard(room.id),fields:{completed:1,durationMs:endedAt-room.startedAt}}])]));
    },
    async drain() { while(pending.size) await Promise.all([...pending]); },
    close() { return closing??= (async()=>{while(pending.size)await Promise.all([...pending]);db.destroy();})(); },
  };
}
