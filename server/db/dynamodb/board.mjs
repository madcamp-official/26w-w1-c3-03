import { retry } from "./client.mjs";
import { ttl } from "./model.mjs";
import { boardId,boardPK,boardFeed,boardRecord,boardFeedItem } from "./board-model.mjs";

export function createBoard(db){
  return {
    post:id=>db.get(boardPK(id),"META"),
    comments:id=>db.query(boardPK(id),"COMMENT#"),
    async list(category,before){
      const feed=await db.range(boardFeed(category),"ENTRY#"+boardId(0),"ENTRY#"+boardId(before-1),21,true);
      const posts=await db.batchGet(feed.map(x=>[boardPK(x.id),"META"]));
      if(posts.length!==feed.length)throw new Error("Board feed reference missing");
      return posts.sort((a,b)=>b.id-a.id);
    },
    create(entry){return retry(async()=>{
      const [sequence,rate,parent]=await Promise.all([db.get("BOARD#SYSTEM","SEQUENCE"),db.get("BOARD#AUTHOR#"+entry.author,"RATE"),
        entry.parent?db.get(boardPK(entry.parent),"META"):null]);
      const recent=(rate?.recent??[]).filter(n=>n>entry.created-60000);
      if(recent.length>=20)return {status:429};
      if(entry.parent&&!parent)return {status:404};
      if(!Number.isSafeInteger(sequence?.next)||sequence.next>=Number.MAX_SAFE_INTEGER)throw new Error("Board sequence unavailable");
      const id=sequence.next+1,record=boardRecord({...entry,id});
      const ratePut=db.put("BOARD#AUTHOR#"+entry.author,"RATE",{entityType:"BOARD_RATE",recent:[...recent,entry.created],
        version:(rate?.version??0)+1,ttlExpiresAt:ttl(Math.max(entry.created,...recent)+60000)},rate?"#v=:v":"attribute_not_exists(PK)");
      if(rate){ratePut.Put.ExpressionAttributeNames={"#v":"version"};ratePut.Put.ExpressionAttributeValues={":v":rate.version};}
      const ops=[db.update("BOARD#SYSTEM","SEQUENCE","SET #n=:next",{":next":id,":old":sequence.next},"#n=:old",{"#n":"next"}),ratePut];
      if(entry.parent){
        ops.push(db.put(boardPK(entry.parent),"COMMENT#"+boardId(id),record),
          db.update(boardPK(entry.parent),"META","ADD replies :one",{":one":1},"attribute_exists(PK) AND entityType=:post"));
        ops.at(-1).Update.ExpressionAttributeValues[":post"]="BOARD_POST";
      }else{
        ops.push(db.put(boardPK(id),"META",record),...([null,entry.category].map(category=>
          db.put(boardFeed(category),"ENTRY#"+boardId(id),boardFeedItem(id)))));
      }
      await db.transact(ops);return {id};
    });},
  };
}
