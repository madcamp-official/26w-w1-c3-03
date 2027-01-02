import { randomUUID } from "node:crypto";
import { moderationEvent } from "../../moderation.mjs";
import { retry } from "./client.mjs";
import { ttl } from "./model.mjs";
import { boardId,boardPK,boardFeed,boardRecord,boardFeedItem,boardReactionSK,boardCount,boardCounts } from "./board-model.mjs";

export function createBoard(db){
  const withReactions=item=>item&&{...item,reactions:boardCounts(item)};
  const removeAll=(pk,rows)=>retry(()=>db.transact(rows.map(row=>db.remove(pk,row.SK))));
  async function feedRows(posts){
    // Older records lack the flag. Fetch only the keys, never the image bytes.
    const legacy=posts.filter(p=>p.hasPhoto===undefined);
    const found=legacy.length ? await db.batchGet(legacy.map(p=>[boardPK(p.id),"PHOTO"]),"PK, SK") : [];
    const photos=new Set(found.map(row=>row.PK));
    return posts.sort((a,b)=>b.id-a.id).map(p=>withReactions({...p,hasPhoto:p.hasPhoto??photos.has(boardPK(p.id))}));
  }
  async function clear(pk,prefix){
    for(;;){
      const page=await db.query(pk,prefix,100,false,true);
      if(page.length)await removeAll(pk,page);
      if(page.length<100)break;
    }
  }
  return {
    async post(id){
      const pk=boardPK(id);
      const [post,image]=await Promise.all([db.get(pk,"META"),db.get(pk,"PHOTO")]);
      return post && {...withReactions(post),photo:image?.photo};
    },
    comments:async id=>(await db.query(boardPK(id),"COMMENT#")).map(withReactions),
    async reacted(post,author){
      const items=await db.query(boardPK(post),boardReactionSK(author));
      return Object.fromEntries(items.map(item=>[item.entry,item.emojis]));
    },
    react({post,entry,author,emoji,on,limit}){return retry(async()=>{
      const pk=boardPK(post),target=entry===post?"META":"COMMENT#"+boardId(entry),sk=boardReactionSK(author,entry);
      const [item,saved]=await Promise.all([db.get(pk,target),db.get(pk,sk)]);
      if(!item)return {status:404};
      const reactions=boardCounts(item),mine=saved?.emojis??[];
      if(mine.includes(emoji)===on)return {reactions,mine};
      if(on&&mine.length>=limit)return {status:409};
      const emojis=on?[...mine,emoji]:mine.filter(x=>x!==emoji),change=on?1:-1;
      const own=db.put(pk,sk,{entityType:"BOARD_REACTION",entry,emojis,version:(saved?.version??0)+1},saved?"#v=:v":"attribute_not_exists(PK)");
      if(saved){own.Put.ExpressionAttributeNames={"#v":"version"};own.Put.ExpressionAttributeValues={":v":saved.version};}
      await db.transact([own,db.update(pk,target,"ADD #count :change",{":change":change},"attribute_exists(PK)",{"#count":boardCount(emoji)})]);
      return {reactions:{...reactions,[emoji]:(reactions[emoji]??0)+change},mine:emojis};
    });},
    async list(category,before){
      const feed=await db.range(boardFeed(category),"ENTRY#"+boardId(0),"ENTRY#"+boardId(before-1),21,true);
      const posts=await db.batchGet(feed.map(x=>[boardPK(x.id),"META"]));
      // A deletion or category move can commit between the index and record reads.
      if(posts.length!==feed.length || posts.some(p=>category&&p.category!==category)){
        const latest=await db.range(boardFeed(category),"ENTRY#"+boardId(0),"ENTRY#"+boardId(before-1),21,true);
        const refreshed=await db.batchGet(latest.map(x=>[boardPK(x.id),"META"]));
        return feedRows(refreshed.filter(p=>!category||p.category===category));
      }
      return feedRows(posts);
    },
    async change({id,commentId,owner,admin,action,title,body,category,photo}){
      const pk=boardPK(id),sk=commentId?"COMMENT#"+boardId(commentId):"META";
      const feedKey="ENTRY#"+boardId(id);
      const result=await retry(async()=>{
        const post=await db.get(pk,"META");
        if(!post)return {status:404};
        const target=commentId?await db.get(pk,sk):post;
        if(!target)return {status:404};
        const moderating=target.author!==owner;
        if(moderating&&!(admin&&action==="delete"))return {status:403};
        const ops=[];
        if(!commentId){
          if(action==="delete"||photo===null)ops.push(db.remove(pk,"PHOTO"));
          else if(photo)ops.push(db.put(pk,"PHOTO",{entityType:"BOARD_PHOTO",photo}));
        }
        const names={"#author":"author"},values={":owner":target.author};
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
            if(photo!==undefined){
              names["#hasPhoto"]="hasPhoto";
              values[":photo"]=!!photo;
              update+=", #hasPhoto=:photo";
            }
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
            // Most threads fit in one transaction, including the four post/photo/index deletes.
            // A moderated delete also needs the audit record and two permission checks.
            const room=moderating?93:96;
            if(post.replies<=room){
              const comments=await db.query(pk,"COMMENT#",98,false,true);
              if(comments.length<=room){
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
          if(moderating){
            const now=Date.now();
            ops.push(db.put("LOG#ADMIN","EVENT#"+String(now).padStart(16,"0")+"#"+randomUUID(),
              {entityType:"ADMIN_EVENT",created_at:now,...moderationEvent(admin.username,id,commentId)}));
            db.guard(ops,admin,true);
          }
        }
        await db.transact(ops);
        return {category:post.category,cleanup:!commentId&&action==="delete"&&values[":count"]===undefined};
      });
      // Once META is removed no new comments can be created.
      if(result.cleanup)await clear(pk,"COMMENT#");
      // 대상이 사라진 뒤에는 새 이모지를 달 수 없으므로 남은 이모지를 마지막에 지운다.
      if(action==="delete"&&!result.status){
        if(!commentId)await clear(pk,"REACTION#");
        else {
          const rows=(await db.query(pk,"REACTION#")).filter(row=>row.entry===commentId);
          for(let i=0;i<rows.length;i+=100)await removeAll(pk,rows.slice(i,i+100));
        }
      }
      return result;
    },
    create({photo,...entry}){return retry(async()=>{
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
        if(entry.replyTo){
          const pk=boardPK(entry.parent),sk="COMMENT#"+boardId(entry.replyTo);
          const target=await db.get(pk,sk);
          if(!target||target.replyTo)return {status:404};
          ops.push({ConditionCheck:{TableName:db.tableName,Key:db.key(pk,sk),
            ConditionExpression:"attribute_exists(PK) AND attribute_not_exists(replyTo)"}});
        }
        ops.push(db.put(boardPK(entry.parent),"COMMENT#"+boardId(id),record),
          db.update(boardPK(entry.parent),"META","ADD replies :one",{":one":1},"attribute_exists(PK) AND entityType=:post"));
        ops.at(-1).Update.ExpressionAttributeValues[":post"]="BOARD_POST";
      }else{
        record.hasPhoto=!!photo;
        if(photo)ops.push(db.put(boardPK(id),"PHOTO",{entityType:"BOARD_PHOTO",photo}));
        ops.push(db.put(boardPK(id),"META",record),...([null,entry.category].map(category=>
          db.put(boardFeed(category),"ENTRY#"+boardId(id),boardFeedItem(id)))));
      }
      await db.transact(ops);return {id};
    });},
  };
}
