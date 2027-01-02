import { createHash, randomBytes } from "node:crypto";
import catalog from "./catalog.json" with { type: "json" };
import { boardRepository } from "./db/board.mjs";

export const boardGroups=["같이해요","질문","잡담","홍보"];
export const boardEmojis=catalog.boardReactions.map(([key])=>key);
export const boardReactionLimit=catalog.boardReactionLimit;
const clean=value=>typeof value==="string"?value.trim():"";
const publicEntry=(entry,owner)=>({id:entry.id,category:entry.category,title:entry.title,body:entry.body,
  cat:entry.cat,created:entry.created,mine:Number(entry.author===owner)});
const publicReactions=(counts,mine)=>boardEmojis.filter(emoji=>counts[emoji]>0)
  .map(emoji=>({emoji,count:counts[emoji],...(mine&&{mine:Number(mine.includes(emoji))})}));

export async function community(db,req,res,body,send,fail,onBoardPost) {
  const board=boardRepository(db),query=new URLSearchParams(req.url.split("?")[1]);
  const cookie=req.headers.cookie?.match(/(?:^|;\s*)flow_board=([a-f0-9]{48})(?:;|$)/)?.[1];
  const key=cookie??randomBytes(24).toString("hex");
  if(!cookie){
    const secure=req.socket.encrypted||req.headers["x-forwarded-proto"]==="https";
    res.setHeader("Set-Cookie","flow_board="+key+"; Path=/api/auth/board; Max-Age=31536000; HttpOnly; SameSite=Lax"+(secure?"; Secure":""));
  }
  const owner=createHash("sha256").update(key).digest("hex"),cat=parseInt(owner.slice(0,8),16)%catalog.cats.length;
  const writing=req.method==="POST",id=Number(query.get("id")),group=writing?body?.category:query.get("category");
  if(query.has("id")&&(!Number.isSafeInteger(id)||id<1))return fail(400,"글 번호를 확인해 주세요.");
  if(writing&&id&&body?.reaction!==undefined){
    const {reaction:emoji,on,entry=id}=body;
    if(!boardEmojis.includes(emoji)||typeof on!=="boolean"||!Number.isSafeInteger(entry)||entry<1)return fail(400,"이모지를 확인해 주세요.");
    const result=await board.react({post:id,entry,author:owner,emoji,on,limit:boardReactionLimit});
    if(result.status===404)return fail(404,"글을 찾을 수 없어요.");
    if(result.status===409)return fail(409,"이모지는 "+boardReactionLimit+"개까지 달 수 있어요.");
    return send(200,{reactions:publicReactions(result.reactions,result.mine)});
  }
  const action=writing ? body?.action ?? "create" : "read";
  const changing=action==="edit"||action==="delete";
  const commentId=body?.commentId ?? null;
  if(writing && !changing && action!=="create")return fail(400,"잘못된 요청이에요.");
  if((changing&&!id)||(body?.commentId!==undefined&&(!changing||!Number.isSafeInteger(commentId)||commentId<1)))
    return fail(400,"글과 댓글 번호를 확인해 주세요.");
  const comment=changing ? commentId!==null : !!id;
  if(!comment&&action!=="delete"&&(writing||group)&&!boardGroups.includes(group))return fail(400,"분류를 선택해 주세요.");
  if(writing){
    const text=clean(body?.body),title=clean(body?.title);
    if(action!=="delete"){
      if(!text||text.length>(comment?200:1000))return fail(400,"내용과 글자 수를 확인해 주세요.");
      if(!comment&&(!title||title.length>60||/[\r\n]/.test(title)))return fail(400,"제목을 확인해 주세요.");
    }
    if(changing){
      const result=await board.change({id,commentId,owner,action,title,body:text,category:group});
      if(result.status===403)return fail(403,"작성한 브라우저에서만 수정하거나 삭제할 수 있어요.");
      if(result.status===404)return fail(404,"글이나 댓글을 찾을 수 없어요.");
      onBoardPost?.({id,action,commentId,category:comment||action==="delete"?result.category:group,previous:result.category});
      return send(200,{id});
    }
    const result=await board.create({parent:id||null,category:id?null:group,title:id?null:title,body:text,author:owner,cat,created:Date.now()});
    if(result.status===429)return fail(429,"잠시 후 다시 등록해 주세요.");
    if(result.status===404)return fail(404,"글을 찾을 수 없어요.");
    if(!id)onBoardPost?.({id:result.id,category:group});
    return send(201,{id:id||result.id});
  }
  if(id){
    const post=await board.post(id);if(!post)return fail(404,"글을 찾을 수 없어요.");
    const [comments,reacted]=await Promise.all([board.comments(id),board.reacted(id,owner)]);
    const detail=entry=>({...publicEntry(entry,owner),reactions:publicReactions(entry.reactions,reacted[entry.id]??[])});
    return send(200,{...detail(post),comments:comments.map(c=>({...detail(c),writer:Number(c.author===post.author)}))});
  }
  const before=Number(query.get("before")??Number.MAX_SAFE_INTEGER);
  if(!Number.isSafeInteger(before)||before<1)return fail(400,"목록 위치를 확인해 주세요.");
  const posts=await board.list(group||null,before);
  return send(200,{cat,posts:posts.slice(0,20).map(p=>({...publicEntry(p,owner),replies:p.replies,reactions:publicReactions(p.reactions)})),more:posts.length>20});
}
