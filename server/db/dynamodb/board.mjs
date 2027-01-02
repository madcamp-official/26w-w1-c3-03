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
      // A deletion or category move can commit between the index and record reads.
      if(posts.length!==feed.length || posts.some(p=>category&&p.category!==category)){
        const latest=await db.range(boardFeed(category),"ENTRY#"+boardId(0),"ENTRY#"+boardId(before-1),21,true);
        const refreshed=await db.batchGet(latest.map(x=>[boardPK(x.id),"META"]));
        return refreshed.filter(p=>!category||p.category===category).sort((a,b)=>b.id-a.id);
      }
      return posts.sort((a,b)=>b.id-a.id);
    },
    async change({id,commentId,owner,action,title,body,category}){
      const pk=boardPK(id),sk=commentId?"COMMENT#"+boardId(commentId):"META";
      const feedKey="ENTRY#"+boardId(id);
      const result=await retry(async()=>{
        const post=await db.get(pk,"META");
        if(!post)return {status:404};
        const target=commentId?await db.get(pk,sk):post;
        if(!target)return {status:404};
        if(target.author!==owner)return {status:403};
        const ops=[];
        const names={"#author":"author"},values={":owner":owner};
        let condition="#author=:owner";
        if(!commentId){
          names["#category"]="category";
          values[":old"]=post.category;
          condition+=" AND #category=:old";
        }
        if(action==="edit"){
          names["#body"]="body";
          values[":body"]=body;
          let update="SET #body=:body";
          if(!commentId){
            names["#title"]="title";
            Object.assign(values,{":title":title,":category":category});
            update+=", #title=:title, #category=:category";
            if(post.category!==category)ops.push(db.remove(boardFeed(post.category),feedKey),
              db.put(boardFeed(category),feedKey,boardFeedItem(id)));
          }
          ops.push(db.update(pk,sk,update,values,condition,names));
        }else{
          if(commentId){
            ops.push(db.update(pk,"META","ADD replies :delta",{":delta":-1,":zero":0},"replies>:zero"));
          }else{
            ops.push(db.remove(boardFeed(null),feedKey),db.remove(boardFeed(post.category),feedKey));
            // Most threads fit in one transaction, including the three post/index deletes.
            if(post.replies<=97){
              const comments=await db.query(pk,"COMMENT#",98,false,true);
              if(comments.length<=97){
                condition+=" AND replies=:count";
                values[":count"]=comments.length;
                for(const row of comments){
                  const drop=db.remove(pk,row.SK);
                  drop.Delete.ConditionExpression="attribute_exists(PK)";
                  ops.push(drop);
                }
              }
            }
          }
          const remove=db.remove(pk,sk);
          Object.assign(remove.Delete,{ConditionExpression:condition,ExpressionAttributeNames:names,ExpressionAttributeValues:values});
          ops.push(remove);
        }
        await db.transact(ops);
        return {category:post.category,cleanup:!commentId&&action==="delete"&&values[":count"]===undefined};
      });
      // Once META is removed no new comments can be created.
      if(result.cleanup){
        for(;;){
          const page=await db.query(pk,"COMMENT#",100,false,true);
          if(!page.length)break;
          await retry(()=>db.transact(page.map(row=>db.remove(pk,row.SK))));
          if(page.length<100)break;
        }
      }
      return result;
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
