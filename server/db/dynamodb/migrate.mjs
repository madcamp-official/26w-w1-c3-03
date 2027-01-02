import { DatabaseSync, backup } from "node:sqlite";
import { existsSync, readFileSync, statSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { accountKey, sessionKey, shard, dayOf, dayMs, ttl, directoryItem, dailyAccountSK, dailyPK, dailyPlay, dailyPlaySK, dailyWords, gameScore, rankingPK, rankingSK, gamePlay, gamePlaysPK, gamePlaysSK } from "./model.mjs";
import catalog from "../../catalog.json" with { type: "json" };
import { rankedGames, rankingName } from "../../games/rankingRules.mjs";
import { isPlayedGame } from "../../games/playedGames.mjs";
import { secretIds } from "../../achievements.mjs";
import { boardGroups,boardEmojis,boardReactionLimit } from "../../community.mjs";
import { boardId,boardPK,boardFeed,boardRecord,boardFeedItem,boardReactionSK,boardCount } from "./board-model.mjs";

export const sourceTables=["accounts","account_activity","administrators","sessions","cat_album","album_imports","album_encounters",
  "achievement_counts","achievement_secrets","rooms","participants","messages","admin_events","client_errors","album_error_details","server_events","board_entries","board_reactions","board_photos","board_reply_targets","daily_words","daily_plays","game_scores","game_plays","daily_names"];
// 게시판, 이모지, 오늘의 단어, 게임 랭킹이 추가되기 전의 백업에는 없는 테이블이다.
const optionalTables=["board_entries","board_reactions","board_photos","board_reply_targets","daily_words","daily_plays","game_scores","game_plays","daily_names"];
const columns={accounts:"username salt password_hash",account_activity:"username registered_at last_login",administrators:"username",
  sessions:"token_hash username expires_at",cat_album:"username cat first_met encounters unread",album_imports:"digest username",
  album_encounters:"username request_id created_at",achievement_counts:"username source clicks wins spins",achievement_secrets:"username secret",
  rooms:"id started_at ended_at",participants:"id room_id client_id_hash nickname",messages:"id room_id participant_id text sent_at",
  admin_events:"id created_at actor action target",client_errors:"id created_at kind retry build browser line column_no",
  album_error_details:"error_id operation status reason retries",server_events:"id created_at area operation code",
  daily_words:"day word",daily_plays:"day browser username started_at guessed_at solved_at guesses",daily_names:"day browser name",game_scores:"game owner name member score created_at",game_plays:"day mode game plays",
  board_reply_targets:"id reply_to",board_photos:"id photo",board_entries:"id parent category title body author cat created",board_reactions:"entry author emoji"};
export async function snapshot(source,destination) {
  source=resolve(source);destination=resolve(destination);
  if(source===destination||existsSync(destination))throw new Error("Backup destination must be a new file");
  if(!existsSync(source))throw new Error("SQLite source does not exist");
  mkdirSync(dirname(destination),{recursive:true});
  const db=new DatabaseSync(source,{readOnly:true});
  try{await backup(db,destination);}finally{db.close();}
  return {path:destination,sha256:createHash("sha256").update(readFileSync(destination)).digest("hex"),bytes:statSync(destination).size};
}
function normalize(value) {
  if(value instanceof Uint8Array)return {binary:Buffer.from(value).toString("base64")};
  if(value instanceof Set)return [...value].sort();
  if(Array.isArray(value))return value.map(normalize);
  if(value&&typeof value==="object")return Object.fromEntries(Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>[k,normalize(value[k])]));
  return value;
}
export function migrationPlan(source,{now=Date.now(),preserveSessions=false}={}) {
  source=resolve(source);
  if(!existsSync(source))throw new Error("SQLite snapshot does not exist");
  if(existsSync(source+"-wal")&&statSync(source+"-wal").size)throw new Error("Use a backup snapshot, not a live WAL database");
  const sha256=createHash("sha256").update(readFileSync(source)).digest("hex"), id=sha256.slice(0,24);
  const sql=new DatabaseSync(source,{readOnly:true}), rows={};
  try {
    if(sql.prepare("PRAGMA integrity_check").get().integrity_check!=="ok"||sql.prepare("PRAGMA foreign_key_check").all().length)throw new Error("SQLite integrity check failed");
    const names=sql.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(x=>x.name).filter(x=>!x.startsWith("sqlite_"));
    // Legacy single-table imports cannot represent the newer anonymous usage totals.
    if(names.includes("usage_counts")) {
      if(sql.prepare("SELECT 1 FROM usage_counts LIMIT 1").get()) throw new Error("Export usage totals before legacy migration");
      names.splice(names.indexOf("usage_counts"),1);
    }
    if(names.some(x=>!sourceTables.includes(x))||sourceTables.filter(x=>!optionalTables.includes(x)).some(x=>!names.includes(x)))throw new Error("Source schema differs from supported schema");
    for(const table of names){
      const actual=sql.prepare('PRAGMA table_info("'+table+'")').all().map(x=>x.name).sort();
      const expected=columns[table].split(" ");
      if(table==="rooms"&&actual.includes("message_count"))expected.push("message_count");
      if(!isDeepStrictEqual(actual,expected.sort()))throw new Error("Source columns differ from supported schema");
    }
    sql.exec("BEGIN");
    for(const table of sourceTables)rows[table]=names.includes(table)?sql.prepare('SELECT * FROM "'+table+'"').all():[];
    if(rows.rooms.some(room => (room.message_count ?? 0) > 0)) {
      throw new Error("SQLite room message counts need a separate migration");
    }
    sql.exec("COMMIT");
  }finally{sql.close();}
  const integer=n=>Number.isSafeInteger(n)&&n>=0;
  for(const a of rows.accounts)if(!(a.salt instanceof Uint8Array)||a.salt.length!==16||!(a.password_hash instanceof Uint8Array)||a.password_hash.length!==32)throw new Error("Unsupported source password hash format");
  for(const s of rows.sessions)if(!/^[a-f0-9]{64}$/.test(s.token_hash)||!integer(s.expires_at))throw new Error("Invalid source session");
  for(const row of rows.cat_album)if(!Number.isInteger(row.cat)||row.cat<0||row.cat>=catalog.cats.length||!integer(row.first_met)||!integer(row.encounters)||row.encounters<1||![0,1].includes(row.unread))throw new Error("Invalid source album");
  for(const row of rows.achievement_counts)if(!/^[a-f0-9]{32}$/.test(row.source)||![row.clicks,row.wins,row.spins].every(integer))throw new Error("Invalid source achievements");
  for(const row of rows.achievement_secrets)if(!secretIds.has(row.secret))throw new Error("Unsupported source achievement secret");
  const items=new Map(), metrics=new Map();
  const put=(pk,sk,item)=>{
    const key=pk+"\0"+sk;if(items.has(key))throw new Error("Duplicate migration key");
    items.set(key,{pk,sk,item:{...item,schemaVersion:1,migrationId:id,sourceSha256:sha256}});
  };
  const posts=new Map(rows.board_entries.filter(x=>x.parent===null).map(x=>[x.id,x]));
  const replies=new Map(),authors=new Map();let maxBoardId=0;
  for(const row of rows.board_entries){
    if(!integer(row.id)||row.id<1||!integer(row.created)||!Number.isInteger(row.cat)||row.cat<0||row.cat>=catalog.cats.length||
      !/^[a-f0-9]{64}$/.test(row.author)||typeof row.body!=="string"||!row.body.trim()||row.body.length>(row.parent===null?1000:200))throw new Error("Invalid source board entry");
    maxBoardId=Math.max(maxBoardId,row.id);
    if(row.parent!==null){
      if(!posts.has(row.parent)||row.category!==null||row.title!==null)throw new Error("Invalid board parent relationship");
      replies.set(row.parent,(replies.get(row.parent)??0)+1);
    }else if(!boardGroups.includes(row.category)||typeof row.title!=="string"||!row.title.trim()||row.title.length>60||/[\r\n]/.test(row.title))throw new Error("Invalid source board post");
    if(row.created>now-60000){const recent=authors.get(row.author)??[];recent.push(row.created);authors.set(row.author,recent);}
  }
  const entries=new Map(rows.board_entries.map(x=>[x.id,x])),counts=new Map(),reactions=new Map();
  for(const row of rows.board_reactions){
    const entry=entries.get(row.entry);
    if(!entry||!/^[a-f0-9]{64}$/.test(row.author)||!boardEmojis.includes(row.emoji))throw new Error("Invalid source board reaction");
    const count=counts.get(row.entry)??{},name=boardCount(row.emoji);count[name]=(count[name]??0)+1;counts.set(row.entry,count);
    const key=row.entry+"#"+row.author,own=reactions.get(key)??{post:entry.parent??entry.id,entry:entry.id,author:row.author,emojis:[]};
    own.emojis.push(row.emoji);reactions.set(key,own);
    if(own.emojis.length>boardReactionLimit)throw new Error("Invalid source board reaction");
  }
  for(const {post,entry,author,emojis}of reactions.values())
    put(boardPK(post),boardReactionSK(author,entry),{entityType:"BOARD_REACTION",entry,emojis,version:1});
  const targets=new Map(rows.board_reply_targets.map(r=>[r.id,r.reply_to]));
  for(const [id,target] of targets){
    const child=entries.get(id),original=entries.get(target);
    if(!child?.parent||!Number.isSafeInteger(target)||target<1||target>=id||targets.has(target)||
      (original&&original.parent!==child.parent))throw new Error("Invalid board reply target");
  }
  for(const source of rows.board_entries){
    const row={...source,...counts.get(source.id),...(targets.has(source.id)&&{replyTo:targets.get(source.id)})};
    if(row.parent===null){
      put(boardPK(row.id),"META",boardRecord(row,replies.get(row.id)??0));
      for(const category of [null,row.category])put(boardFeed(category),"ENTRY#"+boardId(row.id),boardFeedItem(row.id));
    }else put(boardPK(row.parent),"COMMENT#"+boardId(row.id),boardRecord(row));
  }
  for(const {id,photo} of rows.board_photos){
    if(!posts.has(id))throw new Error("Invalid board photo owner");
    put(boardPK(id),"PHOTO",{entityType:"BOARD_PHOTO",photo});
  }
  put("BOARD#SYSTEM","SEQUENCE",{entityType:"BOARD_SEQUENCE",next:maxBoardId});
  for(const [author,recent]of authors)put("BOARD#AUTHOR#"+author,"RATE",{entityType:"BOARD_RATE",recent:recent.sort((a,b)=>a-b),version:1,ttlExpiresAt:ttl(Math.max(...recent)+60000)});
  const metric=(date,bucket,fields)=>{
    const pk="METRIC#"+date+"#"+bucket, values=metrics.get(pk)??{};
    for(const [key,n]of Object.entries(fields))values[key]=(values[key]??0)+n;
    metrics.set(pk,values);
  };
  const profiles=new Map();
  for(const account of rows.accounts){
    if(!/^[a-zA-Z0-9_]{4,20}$/.test(account.username))throw new Error("Source username violates current API rules");
    const key=accountKey(account.username);if(profiles.has(key))throw new Error("Case-insensitive account collision");
    const activity=rows.account_activity.find(x=>x.username.toLowerCase()===account.username.toLowerCase());
    const p={entityType:"ACCOUNT",username:account.username,salt:account.salt,passwordHash:account.password_hash,
      isAdmin:rows.administrators.some(x=>x.username.toLowerCase()===account.username.toLowerCase()),
      registeredAt:activity?.registered_at??null,lastLoginAt:activity?.last_login??null,authVersion:0,passwordVersion:0,sessionSetVersion:0};
    profiles.set(key,p);put(key,"PROFILE",p);put("MEMBERS#"+shard(account.username.toLowerCase()),key,directoryItem(p));
    if(p.registeredAt!==null)metric(dayOf(p.registeredAt),shard(account.username.toLowerCase()),{signups:1});
  }
  if(preserveSessions)for(const s of rows.sessions.filter(x=>x.expires_at>now)){
    const p=profiles.get(accountKey(s.username));if(!p)throw new Error("Session has no account");
    const value={entityType:"SESSION",accountKey:accountKey(p.username),username:p.username,expiresAt:s.expires_at,authVersion:0,ttlExpiresAt:ttl(s.expires_at)};
    put(sessionKey(s.token_hash),"META",value);put(accountKey(p.username),sessionKey(s.token_hash),{...value,entityType:"SESSION_REF"});
  }
  for(const [pk,p]of profiles){
    const same=row=>row.username.toLowerCase()===p.username.toLowerCase(), cats={};
    for(const cat of rows.cat_album.filter(same))cats[cat.cat]={first:cat.first_met,count:cat.encounters,unread:!!cat.unread};
    if(Object.keys(cats).length)put(pk,"ALBUM",{entityType:"ALBUM",cats,version:1});
    for(const row of rows.album_imports.filter(same))put(pk,"IMPORT#"+row.digest,{entityType:"ALBUM_IMPORT",digest:row.digest,importedAt:null});
    for(const row of rows.album_encounters.filter(x=>same(x)&&x.created_at+7*dayMs>now))put(pk,"MEET#"+row.request_id,
      {entityType:"ALBUM_MEET",createdAt:row.created_at,expiresAt:row.created_at+7*dayMs,ttlExpiresAt:ttl(row.created_at+7*dayMs)});
    const summary={entityType:"ACHIEVEMENT_TOTALS",clicks:0,wins:0,spins:0,version:1};
    for(const row of rows.achievement_counts.filter(same)){
      put(pk,"ACHIEVEMENT#SOURCE#"+row.source,{entityType:"ACHIEVEMENT_SOURCE",clicks:row.clicks,wins:row.wins,spins:row.spins,version:1});
      for(const field of ["clicks","wins","spins"]){summary[field]+=row[field];if(!Number.isSafeInteger(summary[field]))throw new Error("Source achievement totals overflow");}
    }
    const secrets=new Set(rows.achievement_secrets.filter(same).map(x=>x.secret));if(secrets.size)summary.secrets=secrets;
    if(summary.clicks||summary.wins||summary.spins||secrets.size)put(pk,"ACHIEVEMENT#TOTALS",summary);
  }
  const days=new Set(rows.daily_words.map(row=>row.day));
  for(const {day,word} of rows.daily_words){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!/^[가-힣]+$/.test(word))throw new Error("Invalid source daily word");
    put(dailyWords,day,{entityType:"DAILY_WORD",word});
  }
  const dailyNames=new Map(rows.daily_names.map(row=>[row.day+"|"+row.browser,row.name]));
  for(const row of rows.daily_names)if(rankingName(row.name)!==row.name||
    !rows.daily_plays.some(play=>play.day===row.day&&play.browser===row.browser&&play.solved_at!==null))throw new Error("Invalid source daily name");
  for(const row of rows.daily_plays){
    const guesses=JSON.parse(row.guesses),account=row.username===null?null:profiles.get(accountKey(row.username));
    if(!days.has(row.day)||!/^[a-f0-9]{64}$/.test(row.browser)||account===undefined||!integer(row.started_at)||
      ![row.guessed_at,row.solved_at].every(time=>time===null||integer(time))||
      !Array.isArray(guesses)||!guesses.every(text=>/^[ㄱ-ㅣ]{5}$/.test(text)))throw new Error("Invalid source daily play");
    put(dailyPK(row.day),dailyPlaySK(row.browser),dailyPlay({day:row.day,browser:row.browser,username:account?.username,
      startedAt:row.started_at,guessedAt:row.guessed_at,solvedAt:row.solved_at,guesses,name:dailyNames.get(row.day+"|"+row.browser)}));
    if(account)put(dailyPK(row.day),dailyAccountSK(row.username),{entityType:"DAILY_ACCOUNT",browser:row.browser});
  }
  for(const row of rows.game_scores){
    const owned=row.member?row.owner==="account:"+row.name.toLowerCase()&&profiles.has(accountKey(row.name))
      :/^browser:[a-f0-9]{64}:/.test(row.owner)&&row.owner.slice(73)===row.name.toLowerCase();
    if(!rankedGames.includes(row.game)||!owned||!integer(row.score)||!integer(row.created_at))throw new Error("Invalid source game score");
    put(rankingPK(row.game),rankingSK(row.owner),gameScore({name:row.name,member:!!row.member,score:row.score,createdAt:row.created_at}));
  }
  for(const row of rows.game_plays){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(row.day)||!isPlayedGame(row.mode,row.game)||!integer(row.plays))throw new Error("Invalid source game play");
    put(gamePlaysPK(row.day),gamePlaysSK(row.mode,row.game),gamePlay(row));
  }
  const rooms=new Map(rows.rooms.map(r=>[r.id,r])), participants=new Map(rows.participants.map(p=>[p.id,p]));
  const legacy=value=>"legacy#"+id+"#"+value;
  const visitors=new Set();
  const messageCounts=new Map();
  for(const message of rows.messages){
    if(!rooms.has(message.room_id)||participants.get(message.participant_id)?.room_id!==message.room_id)throw new Error("Message relationship mismatch");
    messageCounts.set(message.room_id,(messageCounts.get(message.room_id)??0)+1);
  }
  for(const room of rows.rooms){
    const rid=legacy(room.id),date=dayOf(room.started_at);
    put("ROOM#"+rid,"META",{entityType:"ROOM",roomId:rid,startedAt:room.started_at,endedAt:room.ended_at,status:room.ended_at===null?"INTERRUPTED":"CLOSED",legacyId:room.id,messageCount:messageCounts.get(room.id)??0});
    metric(date,shard(rid),{rooms:1,["h"+new Date(room.started_at+9*3600000).getUTCHours()]:1,
      ...(room.ended_at!==null?{completed:1,durationMs:room.ended_at-room.started_at}:{})});
    for(const p of rows.participants.filter(p=>p.room_id===room.id)){
      put("ROOM#"+rid,"PARTICIPANT#"+legacy(p.id),{entityType:"PARTICIPANT",participantId:legacy(p.id),clientIdHash:p.client_id_hash,nickname:p.nickname,legacyId:p.id});
      const vk=date+"#"+p.client_id_hash;if(!visitors.has(vk)){
        visitors.add(vk);const b=shard(p.client_id_hash);
        put("METRIC#"+date+"#"+b,"VISITOR#"+p.client_id_hash,{entityType:"VISITOR"});metric(date,b,{participants:1});
      }
    }
  }
  for(const message of rows.messages.sort((a,b)=>a.id-b.id)){
    const rid=legacy(message.room_id);
    metric(dayOf(message.sent_at),shard(rid),{messages:1});
  }
  for(const row of rows.admin_events)put("LOG#ADMIN","EVENT#"+String(row.created_at).padStart(16,"0")+"#"+String(row.id).padStart(16,"0"),
    {entityType:"ADMIN_EVENT",created_at:row.created_at,actor:row.actor,action:row.action,target:row.target});
  for(const [kind,table,maximum]of [["CLIENT","client_errors",5000],["SERVER","server_events",100]]){
    const log=rows[table].filter(x=>kind!=="CLIENT"||x.created_at>=now-7*dayMs).sort((a,b)=>a.id-b.id).slice(-maximum);
    log.forEach((row,index)=>{
      const {id:sourceId,...body}=row,sequence=index+1;
      const detail=kind==="CLIENT"?rows.album_error_details.find(x=>x.error_id===sourceId):null;
      if(detail){const{error_id,...fields}=detail;Object.assign(body,fields);}
      put("LOG#"+kind,"SLOT#"+String(sequence%maximum).padStart(4,"0"),{...body,entityType:kind+"_ERROR",eventId:legacy(sourceId),sequence,
        ...(kind==="CLIENT"?{ttlExpiresAt:ttl(row.created_at+7*dayMs)}:{})});
    });
    if(log.length)put("LOG#"+kind,"SEQUENCE",{entityType:"SEQUENCE",next:log.length});
  }
  for(const[pk,fields]of metrics)put(pk,"COUNTS",{...fields,entityType:"METRIC"});
  return {id,sha256,now,preserveSessions,sourceCounts:Object.fromEntries(sourceTables.map(t=>[t,rows[t].length])),items:[...items.values()]};
}
export async function verifyMigration(db,plan) {
  let checked=0;
  for(const entry of plan.items){
    const actual=await db.get(entry.pk,entry.sk),expected={...entry.item,...db.key(entry.pk,entry.sk)};
    if(!actual&&["SESSION","SESSION_REF","ALBUM_MEET","CLIENT_ERROR","BOARD_RATE"].includes(entry.item.entityType)&&entry.item.ttlExpiresAt*1000<=Date.now()){checked++;continue;}
    if(!isDeepStrictEqual(normalize(actual),normalize(expected)))throw new Error("Migration verification mismatch at item "+checked);
    checked++;
  }
  return checked;
}
export async function applyMigration(db,plan) {
  const existing=await db.get("SYSTEM","SCHEMA"),lock=await db.get("SYSTEM","MIGRATION");
  if(existing&&existing.boardVersion!==1)throw new Error("Existing destination requires a separately reviewed board upgrade");
  if(existing&&existing.migrationId!==plan.id)throw new Error("Destination already has another schema/migration");
  if(lock&&lock.sourceSha256!==plan.sha256)throw new Error("Destination migration has another source");
  if(!lock)await db.transact([
    {ConditionCheck:{TableName:db.tableName,Key:db.key("SYSTEM","SCHEMA"),ConditionExpression:"attribute_not_exists(PK)"}},
    db.put("SYSTEM","MIGRATION",{entityType:"MIGRATION",sourceSha256:plan.sha256,migrationId:plan.id,status:"IN_PROGRESS",referenceTime:plan.now,preserveSessions:plan.preserveSessions})]);
  if(lock&&(lock.referenceTime!==plan.now||lock.preserveSessions!==plan.preserveSessions))throw new Error("Resume requires the original reference time and session policy");
  let written=0;
  for(const entry of plan.items){
    const old=await db.get(entry.pk,entry.sk);
    if(old){
      if(!isDeepStrictEqual(normalize(old),normalize({...entry.item,...db.key(entry.pk,entry.sk)})))throw new Error("Existing migration data differs");
    }else{await db.single(db.put(entry.pk,entry.sk,entry.item));written++;}
  }
  const checked=await verifyMigration(db,plan);
  if(!existing)await db.transact([
    db.put("SYSTEM","SCHEMA",{entityType:"SYSTEM",schemaVersion:1,boardVersion:1,migrationId:plan.id,sourceSha256:plan.sha256}),
    db.update("SYSTEM","MIGRATION","SET #s=:done",{":done":"COMPLETE",":sha":plan.sha256},"sourceSha256=:sha",{"#s":"status"})]);
  return {written,checked,migrationId:plan.id,sourceSha256:plan.sha256,referenceTime:plan.now,preserveSessions:plan.preserveSessions};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const args=new Map();for(let i=2;i<process.argv.length;i++){const flag=process.argv[i];args.set(flag,process.argv[i+1]?.startsWith("--")||!process.argv[i+1]?true:process.argv[++i]);}
  let db;
  try {
    if(args.has("--backup-source"))console.log(JSON.stringify(await snapshot(args.get("--backup-source"),args.get("--backup-to"))));
    else {
      if(!args.get("--source")||!args.get("--reference-time"))throw new Error("--source and fixed --reference-time are required");
      const now=Number(args.get("--reference-time"));if(!Number.isSafeInteger(now)||now<0)throw new Error("Invalid reference time");
      const plan=migrationPlan(args.get("--source"),{now,preserveSessions:args.has("--preserve-sessions")});
      if(!args.has("--apply")&&!args.has("--verify"))console.log(JSON.stringify({dryRun:true,migrationId:plan.id,sourceSha256:plan.sha256,referenceTime:now,preserveSessions:plan.preserveSessions,sourceCounts:plan.sourceCounts,targetItems:plan.items.length}));
      else {
        if(!/^\d{12}$/.test(args.get("--expected-account")??""))throw new Error("--expected-account is required");
        const { STSClient, GetCallerIdentityCommand }=await import("@aws-sdk/client-sts");
        const { createDynamoClient }=await import("./client.mjs");
        const client=new STSClient({region:"ap-southeast-2"});try{if((await client.send(new GetCallerIdentityCommand({}))).Account!==args.get("--expected-account"))throw new Error("Unexpected AWS project");}finally{client.destroy();}
        db=createDynamoClient({tableName:args.get("--table"),region:"ap-southeast-2"});await db.init();
        if(args.has("--apply")){
          if(args.get("--confirm-source-sha256")!==plan.sha256)throw new Error("Source checksum confirmation required");
          console.log(JSON.stringify(await applyMigration(db,plan)));
        }else console.log(JSON.stringify({checked:await verifyMigration(db,plan)}));
      }
    }
  }catch(error){console.error(JSON.stringify({ok:false,error:error.name,message:/^[A-Za-z0-9 ._/-]+$/.test(error.message)?error.message:"Migration failed; review source schema and permissions"}));process.exitCode=1;}
  finally{db?.destroy();}
}
