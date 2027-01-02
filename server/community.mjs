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

// Accept the bounded JPEG produced by the editor. Check frame size before serving it.
function validPhoto(photo){
  const prefix="data:image/jpeg;base64,";
  if(typeof photo!=="string"||photo.length>380000||!photo.startsWith(prefix))return false;
  const data=Buffer.from(photo.slice(prefix.length),"base64");
  if(data.length<20||data.toString("base64")!==photo.slice(prefix.length)||
    data.readUInt16BE(0)!==0xffd8||data.readUInt16BE(data.length-2)!==0xffd9)return false;
  for(let i=2;i+9<data.length;){
    if(data[i]!==255)return false;
    const marker=data[i+1],size=data.readUInt16BE(i+2);
    if(size<2||i+2+size>data.length)return false;
    if(marker===0xc0||marker===0xc2){
      const h=data.readUInt16BE(i+5),w=data.readUInt16BE(i+7);
      return size>=11&&h>0&&w>0&&Math.max(w,h)<=1600;
    }
    if(marker===0xda)return false;
    i+=2+size;
  }
  return false;
}

export async function community(db,req,res,body,send,fail,onBoardPost,session) {
  const username=session?.username;
  const board=boardRepository(db),query=new URLSearchParams(req.url.split("?")[1]);
  const cookie=req.headers.cookie?.match(/(?:^|;\s*)flow_board=([a-f0-9]{48})(?:;|$)/)?.[1];
  const key=cookie??randomBytes(24).toString("hex");
  if(!cookie){
    const secure=req.socket.encrypted||req.headers["x-forwarded-proto"]==="https";
    res.setHeader("Set-Cookie","flow_board="+key+"; Path=/api/auth/board; Max-Age=31536000; HttpOnly; SameSite=Lax"+(secure?"; Secure":""));
  }
  // Only the validated session identifies an account. Never inherit ownership from a shared browser.
  const browser=createHash("sha256").update(key).digest("hex");
  const owner=username?createHash("sha256").update("board:account:"+username.toLowerCase()).digest("hex"):browser;
  const cat=parseInt(browser.slice(0,8),16)%catalog.cats.length;
  const writing=req.method==="POST",id=Number(query.get("id")),group=writing?body?.category:query.get("category");
  if(query.has("id")&&(!Number.isSafeInteger(id)||id<1))return fail(400,"글 번호를 확인해 주세요.");
  if(writing&&id&&body?.reaction!==undefined){
    const {reaction:emoji,on,entry=id}=body;
    if(!boardEmojis.includes(emoji)||typeof on!=="boolean"||!Number.isSafeInteger(entry)||entry<1)return fail(400,"이모지를 확인해 주세요.");
    const result=await board.react({post:id,entry,author:browser,emoji,on,limit:boardReactionLimit});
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
    const replyTo=body?.replyTo;
    if(replyTo!==undefined&&(!id||changing||!Number.isSafeInteger(replyTo)||replyTo<1))
      return fail(400,"답글을 달 댓글을 확인해 주세요.");
    const photo=body?.photo;
    if(photo!==undefined&&(comment||action==="delete"||(photo!==null&&!validPhoto(photo))))
      return fail(400,"사진을 첨부할 수 없어요. 다른 사진을 선택해 주세요.");
    const text=clean(body?.body),title=clean(body?.title);
    if(action!=="delete"){
      if(!text||text.length>(comment?200:1000))return fail(400,"내용과 글자 수를 확인해 주세요.");
      if(!comment&&(!title||title.length>60||/[\r\n]/.test(title)))return fail(400,"제목을 확인해 주세요.");
    }
    if(changing){
      // 관리자는 다른 사람의 글을 지울 수만 있고 고칠 수는 없다. 저장소가 삭제하면서 권한을 다시 확인한다.
      const admin=action==="delete"&&session?.is_admin?session:undefined;
      const result=await board.change({id,commentId,owner,admin,action,title,photo,body:text,category:group});
      if(result.status===403)return fail(403,"작성자만 수정하거나 삭제할 수 있어요. 로그인 계정을 확인해 주세요.");
      if(result.status===404)return fail(404,"글이나 댓글을 찾을 수 없어요.");
      onBoardPost?.({id,action,commentId,category:comment||action==="delete"?result.category:group,previous:result.category});
      return send(200,{id});
    }
    const result=await board.create({photo,...(replyTo&&{replyTo}),parent:id||null,category:id?null:group,title:id?null:title,body:text,author:owner,cat,created:Date.now()});
    if(result.status===404&&replyTo)return fail(404,"답글을 달 수 없는 댓글이에요. 글을 다시 열어 주세요.");
    if(result.status===429)return fail(429,"잠시 후 다시 등록해 주세요.");
    if(result.status===404)return fail(404,"글을 찾을 수 없어요.");
    if(!id)onBoardPost?.({id:result.id,category:group});
    return send(201,{id:id||result.id,...(replyTo&&{replyId:result.id})});
  }
  if(id){
    const post=await board.post(id);if(!post)return fail(404,"글을 찾을 수 없어요.");
    const [comments,reacted]=await Promise.all([board.comments(id),board.reacted(id,browser)]);
    const detail=entry=>({...publicEntry(entry,owner),reactions:publicReactions(entry.reactions,reacted[entry.id]??[])});
    // Number commenters in this thread only. Keep private author keys on the server.
    const numbers=new Map();
    const replies=comments.map(c=>{
      const entry={...detail(c),...(c.replyTo&&{replyTo:c.replyTo})};
      if(c.author===post.author)return {...entry,writer:1};
      if(!numbers.has(c.author))numbers.set(c.author,numbers.size+1);
      return {...entry,writer:0,anonymousNo:numbers.get(c.author)};
    });
    const item=detail(post);
    return send(200,{...item,writer:item.mine,...(post.photo&&{photo:post.photo}),comments:replies});
  }
  const before=Number(query.get("before")??Number.MAX_SAFE_INTEGER);
  if(!Number.isSafeInteger(before)||before<1)return fail(400,"목록 위치를 확인해 주세요.");
  const posts=await board.list(group||null,before);
  return send(200,{cat,posts:posts.slice(0,20).map(p=>{
    const item=publicEntry(p,owner);
    return {...item,writer:item.mine,hasPhoto:!!p.hasPhoto,replies:p.replies,reactions:publicReactions(p.reactions)};
  }),more:posts.length>20});
}
