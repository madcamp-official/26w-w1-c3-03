import { test } from "node:test";
import assert from "node:assert/strict";
import { connectClient, flushClients, startServer } from "./helpers.mjs";

test("같은 계정의 별도 세션에서 글과 댓글을 관리하고 공유 브라우저의 다른 사용자는 차단한다", async t => {
  const {url} = await startServer(t);
  const request = (path, cookie, data) => fetch(url + "/api/auth/" + path, {
    headers:{cookie,"Content-Type":"application/json"},
    method:data ? "POST" : "GET", body:JSON.stringify(data),
  });
  const credentials = username => ({username,password:"test-password"});
  for(const name of ["Board_A","Board_B"])
    assert.equal((await request("signup","",credentials(name))).status,201);
  const browser = "flow_board=" + "a".repeat(48);
  async function login(name, jar) {
    const res = await request("login",jar,credentials(name));
    assert.equal(res.status,200);
    return jar + "; " + res.headers.get("set-cookie").split(";")[0];
  }
  const first = await login("Board_A",browser);
  const second = await login("board_a","flow_board=" + "b".repeat(48));
  const other = await login("Board_B",browser);
  const post = {category:"잡담",title:"약속",body:"점심"};
  const {id} = await (await request("board",first,post)).json();
  const path = "board?id=" + id;
  const read = async cookie => (await request(path,cookie)).json();
  assert.equal((await request(path,first,{body:"댓글"})).status,201);
  const listed = async cookie => (await (await request("board",cookie)).json()).posts[0];
  for(const cookie of [first,second]){
    const item = await listed(cookie);
    assert.deepEqual([item.mine,item.writer,(await read(cookie)).writer],[1,1,1]);
  }
  const detail = await read(second);
  const commentId = detail.comments[0].id;
  assert.deepEqual([detail.mine,detail.comments[0].mine,detail.comments[0].writer],[1,1,1]);
  assert.doesNotMatch(JSON.stringify(detail),/board_a|"author"/i);
  const edit = {...post,action:"edit",body:"저녁"};
  const reply = {action:"edit",commentId,body:"수정한 댓글"};
  const remove = {action:"delete"};
  const removeReply = {...remove,commentId};
  for(const cookie of [browser,other]){
    const view = await read(cookie);
    assert.deepEqual([view.mine,view.writer,(await listed(cookie)).writer],[0,0,0]);
    assert.deepEqual([view.comments[0].mine,view.comments[0].writer],[0,1]);
    for(const data of [edit,reply,remove,removeReply])
      assert.equal((await request(path,cookie,{...data,username:"Board_A"})).status,403);
  }
  for(const data of [edit,reply])assert.equal((await request(path,second,data)).status,200);
  const updated = await read(first);
  assert.deepEqual([updated.body,updated.comments[0].body],[edit.body,reply.body]);
  assert.equal(updated.writer,1);
  const response = await request(path,second,{body:"답글",replyTo:commentId});
  assert.equal(response.status,201);
  const {replyId} = await response.json();
  for(const cookie of [first,other]){
    const child = (await read(cookie)).comments.find(c => c.id === replyId);
    assert.deepEqual([child.writer,child.mine,child.anonymousNo],[1,Number(cookie===first),undefined]);
  }
  await request("logout",first,{});
  assert.equal((await read(first)).writer,0);
  assert.equal((await read(second)).writer,1);
  assert.equal((await request(path,second,{...remove,commentId:replyId})).status,200);
  assert.equal((await request(path,first,remove)).status,403);
  assert.equal((await request(path,second,removeReply)).status,200);
  assert.deepEqual((await read(second)).comments,[]);
  assert.equal((await request(path,second,remove)).status,200);
  assert.equal((await request(path,second)).status,404);
});

test("비회원 글과 댓글은 각각 작성한 브라우저만 수정·삭제할 수 있다", async t => {
  const app = await startServer(t);
  const board = app.url + "/api/auth/board";
  const reader = await connectClient(t, app.url);
  const events = [];
  reader.on("board_post", event => events.push(event));
  const session = async () => (await fetch(board)).headers.get("set-cookie").split(";")[0];
  const owner = await session(), friend = await session();
  const send = (path, cookie, data) => fetch(board + path, {
    method:"POST", headers:{cookie,"Content-Type":"application/json"}, body:JSON.stringify(data),
  });
  const get = async path => (await fetch(board + path, {headers:{cookie:owner}})).json();
  const original = {title:"저녁", category:"잡담", body:"같이 먹어요"};
  const {id} = await (await send("", owner, original)).json();
  const path = "?id=" + id;
  await send(path, friend, {body:"저요"});
  const initial = await get(path);
  assert.equal(initial.writer,1);
  assert.equal(initial.comments[0].writer,0);
  const commentId = initial.comments[0].id;
  const edit = {action:"edit", category:"같이해요", title:"저녁 약속", body:"  여섯 시  "};
  const reply = {action:"edit", commentId, body:"저도 갈게요"};
  const remove = {action:"delete"};
  for(const data of [edit,remove]){
    assert.equal((await send(path,friend,{...data,mine:1})).status,403);
    assert.equal((await send(path,"",data)).status,403);
    assert.equal((await send(path,owner,{...data,commentId})).status,403);
  }
  for(const data of [{...edit,body:" "},{...edit,title:"줄\n바꿈"},{...edit,category:"전체"},{...remove,commentId:-1},{action:"other"}])
    assert.equal((await send(path,owner,data)).status,400);
  assert.equal((await send(path,friend,{...reply,body:"a".repeat(201)})).status,400);
  assert.equal((await send("",owner,remove)).status,400);
  assert.equal((await send(path,owner,edit)).status,200);
  assert.equal((await send(path,friend,reply)).status,200);
  const updated = await get(path);
  assert.equal(updated.title,edit.title);
  assert.equal(updated.body,"여섯 시");
  assert.equal(updated.created,initial.created);
  assert.equal(updated.comments[0].body,reply.body);
  assert.equal(updated.comments[0].mine,0);
  assert.equal((await get("?category=잡담")).posts.length,0);
  assert.equal((await get("?category=같이해요")).posts[0].replies,1);
  const other = await (await send("",owner,original)).json();
  assert.equal((await send("?id="+other.id,friend,{...remove,commentId})).status,404);
  assert.equal((await send(path,friend,{...remove,commentId})).status,200);
  assert.equal((await send(path,friend,{...remove,commentId})).status,404);
  assert.equal((await get("?category=같이해요")).posts[0].replies,0);
  await send(path,friend,{body:"새 댓글"});
  assert.equal((await send(path,owner,remove)).status,200);
  assert.equal((await fetch(board+path)).status,404);
  assert.equal((await send(path,friend,{body:"늦은 댓글"})).status,404);
  assert.equal((await get("")).posts.length,1);
  assert.equal(app.store.database.prepare("SELECT count(*) n FROM board_entries WHERE parent=?").get(id).n,0);
  await flushClients(app,reader);
  assert.deepEqual(events.map(e=>e.action),[undefined,"edit","edit",undefined,"delete","delete"]);
  assert.ok(events.every(e=>!("author" in e || "body" in e || "title" in e)));
});

test("등록 직후 삭제해도 글 번호와 작성 횟수가 재사용되지 않는다",async t=>{
  const app=await startServer(t);
  const url=app.url+"/api/auth/board";
  const cookie=(await fetch(url)).headers.get("set-cookie").split(";")[0];
  const send=(path,body)=>fetch(url+path,{method:"POST",headers:{cookie,"Content-Type":"application/json"},body:JSON.stringify(body)});
  const post={category:"잡담",title:"테스트",body:"내용"};
  let previous=0;
  for(let i=0;i<20;i++){
    const {id}=await (await send("",post)).json();
    assert.ok(id>previous);
    assert.equal((await send("?id="+id,{action:"delete"})).status,200);
    previous=id;
  }
  assert.equal((await send("",post)).status,429);
});

test("홍보 글은 전체와 홍보 목록에만 나타나며 링크와 댓글을 유지한다", async t => {
  const app = await startServer(t);
  const reader = await connectClient(t, app.url);
  const events = [];
  reader.on("board_post", post => events.push(post));
  const board = app.url + "/api/auth/board";
  const write = (path, data) => fetch(board + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  const body = "캠퍼스 지도\nhttps://example.org/map?a=1&b=2";
  const created = await write("", { title: "[산책팀] 지도", category: "홍보", body });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  assert.equal((await write("?id=" + id, { body: "잘 써봤어요!" })).status, 201);
  for (const category of ["", "홍보", "잡담", "같이해요", "질문"]) {
    const { posts } = await (await fetch(board + "?category=" + category)).json();
    assert.deepEqual(posts.map(p => p.id), !category || category === "홍보" ? [id] : []);
  }
  const detail = await (await fetch(board + "?id=" + id)).json();
  assert.equal(detail.body, body);
  assert.equal(detail.comments.length, 1);
  await flushClients(app, reader);
  assert.deepEqual(events, [{ id, category: "홍보" }]);
});

test("board entries are shared, but author identities stay private", async t => {
  const app = await startServer(t);
  const { url } = app;
  const reader = await connectClient(t, url);
  const notifications = [];
  reader.on("board_post", data => notifications.push(data));
  const board = url + "/api/auth/board";
  const post = (path, body, cookie = "") => fetch(board + path, {
    method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body),
  });
  const initial = await fetch(board);
  const cookie = initial.headers.get("set-cookie").split(";")[0];
  const cat = (await initial.json()).cat;
  const data = { title: "  저녁  ", category: "같이해요", body: "산책 가요" };
  for (const patch of [{ title: " " }, { body: "a".repeat(1001) }, { category: "전체" }]) {
    assert.equal((await post("", { ...data, ...patch })).status, 400);
  }
  const created = await post("", data, cookie);
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const path = "?id=" + id;
  assert.equal((await post(path, { body: " " })).status, 400);
  assert.equal((await post("?id=900", { body: "안녕" })).status, 404);
  assert.equal((await post(path, { body: "저요!" })).status, 201);
  await post(path, { body: "좋아요!" }, cookie);
  const item = await (await fetch(board + path, { headers: { cookie } })).json();
  assert.equal(item.title, "저녁");
  assert.equal(item.cat, cat);
  assert.equal(item.mine, 1);
  assert.deepEqual(item.comments.map(c => [c.mine, c.writer]), [[0,0],[1,1]]);
  assert.ok(!("author" in item) && item.comments.every(c => !("author" in c)));
  const list = await (await fetch(board + "?category=같이해요")).json();
  assert.equal(list.posts[0].mine, 0);
  assert.equal(list.posts[0].replies, 2);
  const guest = (await fetch(board)).headers.get("set-cookie").split(";")[0];
  await post(path, {body:"두 번째 사람"}, guest);
  await post(path, {body:"또 왔어요"}, guest);
  const thread = await (await fetch(board + path)).json();
  assert.deepEqual(thread.comments.map(c => c.anonymousNo), [1, undefined, 2, 2]);
  assert.deepEqual((await (await fetch(board + "?category=잡담")).json()).posts, []);
  assert.deepEqual((await (await fetch(board + "?before=" + id)).json()).posts, []);
  await flushClients(app, reader);
  assert.deepEqual(notifications, [{ id, category: data.category }]);
});

test("이모지는 글과 댓글마다 한 사람이 5개까지 달고 취소할 수 있다", async t => {
  const { url, store } = await startServer(t);
  const board = url + "/api/auth/board";
  const [me, other] = ["a", "b"].map(c => "flow_board=" + c.repeat(48));
  async function call(path, body, cookie = me) {
    const response = await fetch(board + path, {
      ...(body && { method: "POST", body: JSON.stringify(body) }), headers: { "Content-Type": "application/json", cookie },
    });
    return { status: response.status, body: await response.json() };
  }
  const { id } = (await call("", { title: "야식", category: "잡담", body: "치킨?" })).body;
  const path = "?id=" + id;
  await call(path, { body: "좋아요" });
  const comment = (await call(path)).body.comments[0].id;
  const react = (reaction, on = true, cookie = me, entry) => call(path, { reaction, on, entry }, cookie);

  assert.deepEqual((await call(path)).body.reactions, []);
  const saved = await react("heart");
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body, { reactions: [{ emoji: "heart", count: 1, mine: 1 }] });
  await react("heart"); // 같은 요청을 다시 보내도 한 번만 센다.
  assert.deepEqual((await react("heart", true, other)).body.reactions, [{ emoji: "heart", count: 2, mine: 1 }]);
  for (const emoji of ["laugh", "sad", "ok", "no"]) assert.equal((await react(emoji)).status, 200);
  const limited = await react("zzz");
  assert.equal(limited.status, 409);
  assert.match(limited.body.error, /5개/);
  assert.equal((await react("heart")).status, 200);
  assert.equal((await react("zzz", true, other)).status, 200);
  assert.equal((await react("zzz", true, me, comment)).status, 200); // 댓글은 따로 센다.
  assert.equal((await react("no", false)).status, 200);
  assert.equal((await react("zzz")).status, 200);

  const detail = (await call(path, undefined, other)).body;
  assert.deepEqual(detail.reactions.map(r => [r.emoji, r.count, r.mine]),
    [["heart", 2, 1], ["laugh", 1, 0], ["sad", 1, 0], ["ok", 1, 0], ["zzz", 2, 1]]);
  assert.deepEqual(detail.comments[0].reactions, [{ emoji: "zzz", count: 1, mine: 0 }]);
  assert.ok(!JSON.stringify(detail).includes("author"));
  const [listed] = (await call("")).body.posts;
  assert.equal(listed.replies, 1);
  assert.deepEqual(listed.reactions[0], { emoji: "heart", count: 2 });

  for (const body of [{ reaction: "fire", on: true }, { reaction: "heart" }, { reaction: "heart", on: true, entry: "1" }]) {
    assert.equal((await call(path, body)).status, 400);
  }
  const another = (await call("", { title: "다른 글", category: "잡담", body: "안녕" })).body.id;
  assert.equal((await react("heart", true, me, another)).status, 404);
  assert.equal((await call("?id=" + comment, { reaction: "heart", on: true })).status, 404);
  assert.equal((await call("?id=900", { reaction: "heart", on: true })).status, 404);

  const edit = { action: "edit", title: "야식 추천", category: "질문", body: "족발?" };
  assert.equal((await call(path, edit)).status, 200);
  assert.deepEqual((await call(path, undefined, other)).body.reactions, detail.reactions); // 글을 고쳐도 이모지는 남는다.
  const left = entry => store.database.prepare("SELECT count(*) n FROM board_reactions WHERE entry=?").get(entry).n;
  assert.equal((await call(path, { action: "delete", commentId: comment })).status, 200);
  assert.equal(left(comment), 0);
  assert.equal(left(id), 7);
  assert.equal((await call(path, { action: "delete" })).status, 200);
  assert.equal(left(id), 0);
  assert.equal((await react("heart")).status, 404);
});

test("사진은 글 상세에서만 조회되고 작성자만 변경하거나 제거할 수 있다", async t => {
  const app = await startServer(t);
  const board = app.url + "/api/auth/board";
  const owner = (await fetch(board)).headers.get("set-cookie").split(";")[0];
  const send = (path, data, cookie = owner) => fetch(board + path, {
    method:"POST", headers:{cookie,"Content-Type":"application/json"}, body:JSON.stringify(data),
  });
  const get = async path => (await fetch(board + path)).json();
  const photo = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKAP/2Q==";
  const data = {category:"홍보", title:"사진첩", body:"고양이"};
  for (const invalid of ["data:image/svg+xml,<svg/>", "data:image/jpeg;base64,AAAA", photo.repeat(460)]) {
    assert.equal((await send("", {...data, photo:invalid})).status, 400);
  }
  const {id} = await (await send("", {...data, photo})).json();
  const path = "?id=" + id;
  assert.equal((await get(path)).photo, photo);
  assert.equal((await get("")).posts[0].photo, undefined);
  assert.equal((await get("")).posts[0].hasPhoto, true);
  assert.equal((await send(path, {body:"댓글", photo})).status, 400);
  const edit = {...data, action:"edit", title:"변경"};
  assert.equal((await send(path, {...edit, photo:null}, "")).status, 403);
  assert.equal((await send(path, edit)).status, 200);
  assert.equal((await get(path)).photo, photo);
  assert.equal((await send(path, {...edit, photo:null})).status, 200);
  assert.equal((await get(path)).photo, undefined);
  assert.equal((await get("")).posts[0].hasPhoto, false);
  assert.equal((await send(path, {...edit, photo})).status, 200);
  assert.equal((await get(path)).photo, photo);
  assert.equal((await send(path, {action:"delete"})).status, 200);
  assert.equal(app.store.database.prepare("SELECT count(*) AS n FROM board_photos").get().n, 0);
});

test("같은 글의 원댓글에만 답글을 달고 원댓글 삭제 후에도 답글 소유권과 개수를 유지한다", async t => {
  const app = await startServer(t);
  const board = app.url + "/api/auth/board";
  const session = async () => (await fetch(board)).headers.get("set-cookie").split(";")[0];
  const a = await session(), b = await session();
  const send = (path, data, cookie = a) => fetch(board + path, {
    method:"POST", headers:{cookie,"Content-Type":"application/json"}, body:JSON.stringify(data),
  });
  const get = async path => (await fetch(board + path, {headers:{cookie:b}})).json();
  const data = {category:"홍보",title:"프로젝트",body:"테스트"};
  const create = async () => "?id=" + (await (await send("",data)).json()).id;
  const path = await create(), other = await create();
  await send(path,{body:"원댓글"});
  const replyTo = (await get(path)).comments[0].id;
  const reply = {body:"답글",replyTo};
  assert.equal((await send(other,reply,b)).status,404);
  assert.equal((await send("",{...data,replyTo})).status,400);
  assert.equal((await send(path,{...reply,replyTo:0})).status,400);
  const {replyId} = await (await send(path,reply,b)).json();
  const child = (await get(path)).comments[1];
  assert.equal(child.id,replyId);
  assert.equal(child.replyTo,replyTo);
  assert.equal(child.mine,1);
  assert.equal((await send(path,{body:"중첩",replyTo:replyId})).status,404);
  const edit = {action:"edit",commentId:replyId,body:"수정"};
  assert.equal((await send(path,edit)).status,403);
  assert.equal((await send(path,{action:"delete",commentId:replyTo})).status,200);
  assert.equal((await send(path,reply,b)).status,404);
  assert.equal((await send(path,edit,b)).status,200);
  const remaining = (await get(path)).comments;
  assert.equal(remaining.length,1);
  assert.equal(remaining[0].body,"수정");
  assert.equal(remaining[0].replyTo,replyTo);
  assert.equal((await get("")).posts[1].replies,1);
  assert.equal((await send(path,{action:"delete",commentId:replyId},b)).status,200);
  assert.equal(app.store.database.prepare("SELECT count(*) AS n FROM board_reply_targets").get().n,0);
});

test("관리자는 회원과 비회원의 글과 댓글을 지울 수 있지만 고칠 수는 없고, 지운 기록이 남는다", async t => {
  const app = await startServer(t), db = app.store.database;
  const call = async (path, cookie, data) => {
    const response = await fetch(app.url + "/api/auth/" + path, {
      method:data ? "POST" : "GET", headers:{cookie,"Content-Type":"application/json"}, body:JSON.stringify(data),
    });
    return {status:response.status, data:await response.json(), cookie:response.headers.get("set-cookie")?.split(";")[0]};
  };
  const login = async username => {
    const credentials = {username, password:"test-password"};
    await call("signup", "", credentials);
    return (await call("login", "", credentials)).cookie;
  };
  const admin = await login("Operator"), member = await login("Member"), stranger = await login("Stranger");
  db.exec("INSERT INTO administrators VALUES ('Operator')");
  const guest = (await call("board", "")).cookie;
  const write = async cookie => (await call("board", cookie, {category:"잡담", title:"비밀 제목", body:"비밀 본문"})).data.id;
  const path = id => "board?id=" + id, remove = {action:"delete"};
  const [byMember, byGuest, byAdmin] = [await write(member), await write(guest), await write(admin)];
  await call(path(byMember), guest, {body:"비회원 댓글"});
  await call(path(byMember), member, {body:"회원 댓글"});
  const [first, second] = (await call(path(byMember), admin)).data.comments.map(comment => comment.id);

  for (const data of [{action:"edit", category:"잡담", title:"바꿈", body:"바꿈"}, {action:"edit", commentId:first, body:"바꿈"}])
    assert.equal((await call(path(byMember), admin, data)).status, 403);
  for (const cookie of [stranger, guest]) assert.equal((await call(path(byMember), cookie, {...remove, isAdmin:true})).status, 403);

  assert.equal((await call(path(byMember), admin, {...remove, commentId:first})).status, 200);
  assert.deepEqual((await call(path(byMember), member)).data.comments.map(comment => comment.id), [second]);
  for (const id of [byMember, byGuest, byAdmin]) {
    assert.equal((await call(path(id), admin, remove)).status, 200);
    assert.equal((await call(path(id), admin)).status, 404);
    assert.equal((await call(path(id), admin, remove)).status, 404);
  }
  assert.equal(db.prepare("SELECT count(*) n FROM board_entries").get().n, 0);
  const {events} = (await call("admin/dashboard?view=security", admin)).data;
  // 관리자가 쓴 글을 본인이 지운 것은 기록하지 않는다.
  assert.deepEqual(events.map(event => [event.actor, event.action, event.target]), [
    ["Operator", "delete_post", "글 " + byGuest], ["Operator", "delete_post", "글 " + byMember],
    ["Operator", "delete_comment", "글 " + byMember + " 댓글 " + first],
  ]);
  assert.doesNotMatch(JSON.stringify(events), /비밀|Member/);

  // 권한을 잃으면 바로 막히고, 기록하지 못하면 삭제도 취소한다.
  const last = await write(member);
  db.exec("DELETE FROM administrators");
  assert.equal((await call(path(last), admin, remove)).status, 403);
  db.exec("INSERT INTO administrators VALUES ('Operator'); ALTER TABLE admin_events RENAME TO unavailable");
  assert.equal((await call(path(last), admin, remove)).status, 503);
  assert.equal((await call(path(last), member)).status, 200);
});
