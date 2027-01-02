import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import catalog from "../catalog.json" with { type: "json" };
import { migrationFixture } from "./migration-fixture.mjs";
import { snapshot, migrationPlan, applyMigration, verifyMigration } from "../db/dynamodb/migrate.mjs";
import { startServer, connectClient, dispatch, matchPair, recordEvents, flushClients } from "./helpers.mjs";

test("DynamoDB 실제 저장소: 인증·도감·업적·관리자·채팅·지연 종료", {
  skip:process.env.DYNAMODB_INTEGRATION!=="1", timeout:180000,
},async t=>{
  const {createDynamoClient}=await import("../db/dynamodb/client.mjs");
  const namespace="TEST#"+randomUUID()+"#", keys=new Map();
  const options={tableName:"flowcat-chat-dev",region:"ap-southeast-2",namespace};
  const errors=[];
  const app=await startServer(t,{driver:"dynamodb",storageOptions:{...options,initialize:true,
    trackKey:key=>keys.set(JSON.stringify(key),key)},logger:{error:line=>errors.push(line)}});
  t.after(async()=>{
    await app.close();
    const cleanup=createDynamoClient(options);
    try {for(const key of keys.values()){
      assert.ok(key.PK.startsWith(namespace));
      await cleanup.single({Delete:{TableName:options.tableName,Key:key}});
    }}finally{cleanup.destroy();}
  });
  async function request(path,payload,cookie,method="POST",extra={}){
    const res=await fetch(app.url+"/api/auth/"+path,{method,headers:{Connection:"close",
      ...(payload?{"Content-Type":"application/json"}:{}),...(cookie?{Cookie:cookie}:{}),...extra},
      body:payload?JSON.stringify(payload):undefined});
    const text=await res.text();return {status:res.status,body:text?JSON.parse(text):null,cookie:res.headers.get("set-cookie")?.split(";")[0]};
  }
  const member={username:"MemberA",password:"abc12345"}, operator={username:"operator",password:"abc12345"};
  const signups=await Promise.all([request("signup",member),request("signup",{...member,username:"MEMBERA"})]);
  assert.deepEqual(signups.map(x=>x.status).sort(),[201,409]);
  assert.equal((await request("signup",operator)).status,201);
  await app.store.database.updateAdmin("서버 CLI","grant","operator");
  const login=await request("login",member), admin=await request("login",operator);
  assert.equal(login.status,200);assert.equal(admin.status,200);
  const me=await request("me",null,login.cookie,"GET");
  assert.equal(me.body.username,signups.find(x=>x.status===201).body.username);
  assert.equal((await request("me",null,admin.cookie,"GET")).body.isAdmin,true);

  const guest=Array(catalog.cats.length).fill(null);guest[0]={first:123,count:2,unread:true};
  const album=(body)=>request("album",{owner:me.body.username,...body},login.cookie);
  assert.equal((await album({action:"load",guest})).body.entries[0].count,2);
  assert.equal((await album({action:"load",guest})).body.entries[0].count,2);
  const meetId=randomUUID().replaceAll("-","");
  const meetings=await Promise.all([album({action:"meet",cat:0,requestId:meetId}),album({action:"meet",cat:0,requestId:meetId})]);
  assert.ok(meetings.every(x=>x.status===200&&x.body.entries[0].count===3));
  await album({action:"read",cat:0});
  const afterRead=await album({action:"meet",cat:0,requestId:randomUUID().replaceAll("-","")});
  assert.equal(afterRead.body.entries[0].unread,false);
  const source=randomUUID().replaceAll("-","");
  const achievement=progress=>album({action:"achievements",progress:{source,...progress}});
  assert.equal((await achievement({clicks:8,wins:2,spins:3,secrets:["buffet"]})).body.clicks,8);
  assert.equal((await achievement({clicks:3,wins:1,spins:0})).body.clicks,8);

  // 실제 비동기 세션 조회 이후에도 유효한 소품은 상대에게 전달된다.
  const dressed=await connectClient(t,app.url), partner=await connectClient(t,app.url);
  const dressedWaiting=once(dressed,"waiting"), partnerMatched=once(partner,"matched");
  dressed.emit("join_queue",{sessionId:me.body.sessionId,outfit:["paw"]});
  await dressedWaiting;
  partner.emit("join_queue");
  assert.deepEqual((await partnerMatched)[0].partnerOutfit,["paw"]);
  const dressedLeft=once(partner,"partner_left");
  dressed.emit("leave_room");
  await dressedLeft;
  dressed.disconnect();
  partner.disconnect();
  await app.store.drain();

  const queued=await connectClient(t,app.url);
  const waiting=once(queued,"waiting");queued.emit("join_queue",{sessionId:me.body.sessionId});await waiting;
  const pendingQueue=await connectClient(t,app.url);
  const owner=app.store.database.accounts.session;
  let releaseOwner,ownerEntered;
  const holdOwner=new Promise(resolve=>{releaseOwner=resolve;}),ownerStarted=new Promise(resolve=>{ownerEntered=resolve;});
  let delayed=false;
  app.store.database.accounts.session=async(...args)=>{
    const result=await owner(...args);
    if(!delayed){delayed=true;ownerEntered();await holdOwner;}
    return result;
  };
  pendingQueue.emit("join_queue",{sessionId:me.body.sessionId});await ownerStarted;
  const pendingDisconnected=once(pendingQueue,"disconnect");
  const disconnected=once(queued,"disconnect");
  const revoke=await request("admin/revoke",{username:"membera"},admin.cookie,"POST",{"X-Flow-Admin":"1"});
  assert.equal(revoke.status,200);await disconnected;
  releaseOwner();await pendingDisconnected;app.store.database.accounts.session=owner;
  assert.equal((await request("me",null,login.cookie,"GET")).body.username,null);

  const [a,b,c,d]=await Promise.all(Array.from({length:4},()=>connectClient(t,app.url)));
  await matchPair(app,a,b);await matchPair(app,c,d);await app.store.drain();
  const room=app.state.rooms.get(app.state.users.get(a.id).roomId);
  const delivered=once(b,"new_message"), unrelated=recordEvents(d,"new_message");
  await dispatch(app,a,"send_message",{text:"DynamoDB 통합 검증"});
  assert.equal((await delivered)[0].text,"DynamoDB 통합 검증");await app.store.drain();
  const messages=await app.store.db.query("ROOM#"+room.id,"MESSAGE#");
  assert.equal(messages.length,1);assert.equal(messages[0].text,"DynamoDB 통합 검증");assert.equal(unrelated.length,0);
  const participants=await app.store.db.query("ROOM#"+room.id,"PARTICIPANT#");
  assert.ok(participants.every(p=>!p.username&&!p.accountKey));

  // 실제 AWS 응답을 지연시킨 동안 퇴장시켜 늦은 전달을 차단한다.
  const originalSend=app.store.db.doc.send.bind(app.store.db.doc);
  let release, entered;
  const held=new Promise(resolve=>{release=resolve;}), started=new Promise(resolve=>{entered=resolve;});
  app.store.db.doc.send=async(command,...args)=>{
    if(command.input.TransactItems?.some(op=>op.Put?.Item?.entityType==="MESSAGE")){entered();await held;}
    return originalSend(command,...args);
  };
  const late=recordEvents(b,"new_message");
  await dispatch(app,a,"send_message",{text:"종료 중 지연된 저장"});await started;
  await dispatch(app,a,"leave_room");release();await app.store.drain();
  app.store.db.doc.send=originalSend;await flushClients(app,b);
  assert.equal(late.length,0);
  assert.equal((await app.store.db.get("ROOM#"+room.id,"META")).status,"CLOSED");

  const stats=await request("admin/dashboard?view=overview&days=7",null,admin.cookie,"GET");
  assert.equal(stats.status,200);assert.equal(stats.body.total,2);
  assert.equal(stats.body.series.reduce((n,x)=>n+x.rooms,0),3);
  assert.equal(stats.body.series.reduce((n,x)=>n+x.messages,0),2);
  const members=await request("admin/dashboard?view=members&filter=active",null,admin.cookie,"GET");
  assert.equal(members.status,200);assert.equal(members.body.members.length,1);
  assert.equal((await fetch(app.url+"/healthz")).status,200);
  assert.equal(errors.length,0,errors.join("\n"));

  // TTL 삭제가 늦어 실제 항목이 남아 있어도 서버가 만료를 판정한다.
  const nextLogin=await request("login",member);
  const nextMe=await request("me",null,nextLogin.cookie,"GET");
  await app.store.db.single(app.store.db.update("SESSION#"+nextMe.body.sessionId,"META","SET expiresAt=:expired",{":expired":Date.now()-1}));
  assert.equal((await request("me",null,nextLogin.cookie,"GET")).body.username,null);
  const changed=await request("admin/password",{current:operator.password,next:"changed-admin-12345"},admin.cookie,"POST",{"X-Flow-Admin":"1"});
  assert.equal(changed.status,200);
  assert.equal((await request("me",null,admin.cookie,"GET")).body.username,null);
  assert.equal((await request("login",operator)).status,401);
  assert.equal((await request("login",{...operator,password:"changed-admin-12345"})).status,200);

  // 저장 장애는 진단에 남기되 현재 정책대로 유효한 방의 실시간 대화는 계속한다.
  const otherRoom=app.state.rooms.get(app.state.users.get(c.id).roomId);
  app.store.db.doc.send=async(command,...args)=>{
    if(command.input.TransactItems?.some(op=>op.Put?.Item?.entityType==="MESSAGE")){
      const error=new Error("Injected write failure");error.name="ServiceUnavailable";throw error;
    }
    return originalSend(command,...args);
  };
  const continued=once(d,"new_message");
  await dispatch(app,c,"send_message",{text:"저장 장애 중 실시간 전달"});
  assert.equal((await continued)[0].text,"저장 장애 중 실시간 전달");
  await app.store.drain();app.store.db.doc.send=originalSend;
  assert.equal((await app.store.db.query("ROOM#"+otherRoom.id,"MESSAGE#")).length,0);
  assert.ok(errors.some(line=>line.includes("save_message failed")));
});

test("DynamoDB 실제 이전 리허설: 재실행·전수 대조·기존 로그인·원본 보존",{
  skip:process.env.DYNAMODB_INTEGRATION!=="1",timeout:300000,
},async t=>{
  const {createDynamoClient}=await import("../db/dynamodb/client.mjs");
  const namespace="TEST#"+randomUUID()+"#",keys=new Map();
  const options={tableName:"flowcat-chat-dev",region:"ap-southeast-2",namespace,trackKey:key=>keys.set(JSON.stringify(key),key)};
  const dir=mkdtempSync(join(tmpdir(),"flowcat-dynamo-rehearsal-"));
  const source=join(dir,"source.sqlite"),target=join(dir,"snapshot.sqlite"),now=Date.now();
  const fixture=migrationFixture(source,now);await snapshot(source,target);fixture.store.close();
  const before=readFileSync(target),plan=migrationPlan(target,{now,preserveSessions:true});
  const db=createDynamoClient(options);let app;
  t.after(async()=>{
    try{if(app)await app.close();for(const key of keys.values()){
      assert.ok(key.PK.startsWith(namespace));await db.single({Delete:{TableName:options.tableName,Key:key}});
    }}finally{db.destroy();rmSync(dir,{recursive:true,force:true});}
  });
  await db.init();
  const first=await applyMigration(db,plan);
  assert.equal(first.written,plan.items.length);assert.equal(first.checked,plan.items.length);
  assert.equal((await applyMigration(db,plan)).written,0);
  assert.equal(await verifyMigration(db,plan),plan.items.length);
  await assert.rejects(()=>applyMigration(db,{...plan,id:"another-migration"}),/another schema/);
  await db.single(db.update("ACCOUNT#fixturea","PROFILE","SET registeredAt=:time",{":time":now}));
  await assert.rejects(()=>verifyMigration(db,plan),/verification mismatch/);
  await db.single(db.update("ACCOUNT#fixturea","PROFILE","SET registeredAt=:time",{":time":now-10000}));
  assert.equal(await verifyMigration(db,plan),plan.items.length);
  app=await startServer(t,{driver:"dynamodb",storageOptions:options});
  const headers={Connection:"close",Cookie:"flow_session="+fixture.token};
  const me=await fetch(app.url+"/api/auth/me",{headers});
  assert.equal(me.status,200);assert.equal((await me.json()).username,"FixtureA");
  const login=await fetch(app.url+"/api/auth/login",{method:"POST",headers:{Connection:"close","Content-Type":"application/json"},
    body:JSON.stringify({username:"fixturea",password:fixture.password})});
  assert.equal(login.status,200);assert.equal((await login.json()).username,"FixtureA");
  const album=await fetch(app.url+"/api/auth/album",{method:"POST",headers:{...headers,"Content-Type":"application/json"},
    body:JSON.stringify({owner:"FixtureA",action:"load",guest:Array(catalog.cats.length).fill(null)})});
  assert.equal(album.status,200);assert.equal((await album.json()).entries[0].count,3);
  const stats=await fetch(app.url+"/api/auth/admin/dashboard?view=overview&days=7",{headers});
  assert.equal(stats.status,200);const report=await stats.json();
  assert.equal(report.series.reduce((n,x)=>n+x.messages,0),2);
  assert.equal(report.series.reduce((n,x)=>n+x.participants,0),2);
  const boardCookie="flow_board="+fixture.boardToken;
  async function board(path="",payload,cookie=boardCookie){
    const response=await fetch(app.url+"/api/auth/board"+path,{method:payload?"POST":"GET",headers:{Connection:"close",Cookie:cookie,
      ...(payload?{"Content-Type":"application/json"}:{})},body:payload?JSON.stringify(payload):undefined});
    return {status:response.status,body:await response.json()};
  }
  const firstPost=await board("?id=1");assert.equal(firstPost.status,200);
  assert.equal(firstPost.body.title,"첫 게시글");assert.equal(firstPost.body.mine,1);
  assert.equal(firstPost.body.comments[0].id,2);assert.equal(firstPost.body.comments[0].writer,1);
  assert.ok(!("author" in firstPost.body)&&!("author" in firstPost.body.comments[0]));
  assert.equal((await board("?id=20")).body.comments[0].writer,0);
  assert.deepEqual(firstPost.body.reactions,[{emoji:"heart",count:2,mine:1},{emoji:"zzz",count:1,mine:1}]);
  assert.deepEqual((await board("?id=1",{reaction:"zzz",on:false})).body.reactions,[{emoji:"heart",count:2,mine:1}]);
  const newPost=await board("",{category:"잡담",title:"새 글",body:"이전 후 작성"});
  assert.equal(newPost.status,201);assert.equal(newPost.body.id,22);
  assert.equal((await board("?id=1",{body:"이전된 글에 새 댓글"})).status,201);
  assert.equal((await board("?id=1")).body.comments.length,2);
  assert.equal((await board("?id=2",{body:"댓글에 댓글은 거절"})).status,404);
  for(let i=0;i<22;i++)assert.equal((await board("",{category:"잡담",title:"목록 "+i,body:"페이지 검증"},"flow_board="+(i%2?"b":"c").repeat(48))).status,201);
  const page1=await board();assert.equal(page1.body.posts.length,20);assert.equal(page1.body.more,true);
  const page2=await board("?before="+page1.body.posts.at(-1).id);
  assert.equal(page2.body.posts.length,6);assert.equal(page2.body.more,false);
  assert.equal(new Set([...page1.body.posts,...page2.body.posts].map(x=>x.id)).size,26);
  const category=await board("?category=질문");assert.deepEqual(category.body.posts.map(x=>[x.id,x.replies]),[[1,2]]);
  const limitedCookie="flow_board="+"f".repeat(48);
  for(let i=0;i<19;i++)assert.equal((await board("?id=1",{body:"횟수 검증"},limitedCookie)).status,201);
  const limited=await Promise.all([board("?id=1",{body:"동시 등록 A"},limitedCookie),board("?id=1",{body:"동시 등록 B"},limitedCookie)]);
  assert.deepEqual(limited.map(x=>x.status).sort(),[201,429]);
  const finalPost=await board("?id=1");assert.equal(finalPost.body.comments.length,22);
  assert.equal((await board("?category=질문")).body.posts[0].replies,22);
  const edit={action:"edit",title:"변경",body:"수정",category:"홍보"};
  assert.equal((await board("?id=22",edit,limitedCookie)).status,403);
  assert.equal((await board("?id=22",edit)).status,200);
  assert.equal((await board("?category=홍보")).body.posts[0].id,22);
  assert.equal((await board("?id=1",{action:"edit",commentId:2,body:"수정된 댓글"})).status,200);
  assert.equal((await board("?id=1")).body.comments[0].body,"수정된 댓글");
  assert.equal((await board("?id=1",{action:"delete",commentId:2})).status,200);
  assert.equal((await board("?category=질문")).body.posts[0].replies,21);
  assert.equal((await board("?id=1",{action:"delete"})).status,200);
  assert.equal((await board("?id=1")).status,404);
  assert.equal((await board("?category=질문")).body.posts.length,0);
  assert.deepEqual(readFileSync(target),before);
});
