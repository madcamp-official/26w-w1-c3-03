import { createHash, scryptSync } from "node:crypto";
import { createChatStore } from "../db/store.mjs";

// 모두 가상 데이터다. 실제 운영 DB·회원·대화는 테스트에 사용하지 않는다.
export function migrationFixture(path, now) {
  const store=createChatStore({databasePath:path});
  const db=store.database;
  const salt=Buffer.alloc(16,17),password="fixture123";
  const passwordHash=scryptSync(password,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024});
  db.prepare("INSERT INTO accounts VALUES(?,?,?)").run("FixtureA",salt,passwordHash);
  db.prepare("INSERT INTO administrators VALUES(?)").run("FixtureA");
  const token="e".repeat(64),hash=createHash("sha256").update(token).digest("hex");
  db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(hash,"FixtureA",now+86400000);
  db.prepare("INSERT INTO sessions VALUES(?,?,?)").run("f".repeat(64),"FixtureA",now-1);
  db.prepare("UPDATE account_activity SET registered_at=?,last_login=?").run(now-10000,now-1000);
  db.prepare("INSERT INTO cat_album VALUES(?,?,?,?,?)").run("FixtureA",0,now-1000,3,0);
  db.prepare("INSERT INTO album_imports VALUES(?,?)").run("a".repeat(64),"FixtureA");
  db.prepare("INSERT INTO album_encounters VALUES(?,?,?)").run("FixtureA","b".repeat(32),now-1000);
  db.prepare("INSERT INTO achievement_counts VALUES(?,?,?,?,?)").run("FixtureA","c".repeat(32),4,2,1);
  db.prepare("INSERT INTO achievement_counts VALUES(?,?,?,?,?)").run("FixtureA","d".repeat(32),3,1,2);
  db.prepare("INSERT INTO achievement_secrets VALUES(?,?)").run("FixtureA","buffet");
  db.prepare("INSERT INTO rooms(id,started_at,ended_at) VALUES(?,?,NULL)").run(1,now-5000);
  db.prepare("INSERT INTO rooms(id,started_at,ended_at) VALUES(?,?,NULL)").run(2,now-1000);
  for(const [id,room,hash,name]of [[1,1,"1".repeat(64),"첫 고양이"],[2,1,"2".repeat(64),"둘째 고양이"],[3,2,"1".repeat(64),"첫 고양이"]])
    db.prepare("INSERT INTO participants VALUES(?,?,?,?)").run(id,room,hash,name);
  db.prepare("INSERT INTO messages VALUES(?,?,?,?,?)").run(1,1,1,"이전 검증용 가상 대화",now-4000);
  db.prepare("INSERT INTO messages VALUES(?,?,?,?,?)").run(2,1,2,"순서 검증",now-3000);
  db.prepare("UPDATE rooms SET ended_at=? WHERE id=1").run(now-2000);
  db.prepare("INSERT INTO admin_events VALUES(?,?,?,?,?)").run(1,now-900,"서버 CLI","grant","FixtureA");
  db.prepare("INSERT INTO client_errors VALUES(?,?,?,?,?,?,?,?)").run(1,now-800,"album",0,"test-build","other",0,0);
  db.prepare("INSERT INTO album_error_details VALUES(?,?,?,?,?)").run(1,"meet",503,"network",1);
  db.prepare("INSERT INTO server_events VALUES(?,?,?,?,?)").run(1,now-700,"db","save_message","TIMEOUT");
  const boardToken="d".repeat(48),boardAuthor=createHash("sha256").update(boardToken).digest("hex");
  for(const entry of [[1,null,"질문","첫 게시글","본문",boardAuthor,0,now-120000],
    [2,1,null,null,"글쓴이 댓글",boardAuthor,0,now-119000],
    [9,null,"같이해요","산책","함께해요","a".repeat(64),1,now-118000],
    [20,null,"잡담","마지막 글","보존 검증",boardAuthor,0,now-117000],
    [21,20,null,null,"다른 작성자 댓글","a".repeat(64),1,now-116000]])
    db.prepare("INSERT INTO board_entries VALUES(?,?,?,?,?,?,?,?)").run(...entry);
  for(const reaction of [[1,boardAuthor,"heart"],[1,boardAuthor,"zzz"],[1,"a".repeat(64),"heart"],[21,boardAuthor,"ok"]])
    db.prepare("INSERT INTO board_reactions VALUES(?,?,?)").run(...reaction);
  db.prepare("INSERT INTO daily_words VALUES(?,?)").run("2027-01-10","수박");
  for(const play of [["1".repeat(64),"fixturea",now-500,now-100,now-100,'["ㄱㅡㄴㅓㅣ","ㅅㅜㅂㅏㄱ"]'],["2".repeat(64),null,now-400,null,null,"[]"]])
    db.prepare("INSERT INTO daily_plays VALUES('2027-01-10',?,?,?,?,?,?)").run(...play);
  db.prepare("INSERT INTO daily_plays VALUES('2027-01-11',?,NULL,?,?,?,?)").run("4".repeat(64),now-300,now-200,now-200,'["ㅅㅜㅂㅏㄱ"]');
  db.prepare("INSERT INTO daily_words VALUES(?,?)").run("2027-01-11","사과");
  db.prepare("INSERT INTO daily_names VALUES(?,?,?)").run("2027-01-11","4".repeat(64),"졸린 냥이");
  for(const score of [["yacht","account:fixturea","FixtureA",1,210,now-90],["darts","browser:"+"3".repeat(64)+":치즈","치즈",0,120,now-80]])
    db.prepare("INSERT INTO game_scores VALUES(?,?,?,?,?,?)").run(...score);
  for(const play of [["2027-01-10","duel","yacht",3],["2027-01-10","solo","yacht",5]])
    db.prepare("INSERT INTO game_plays VALUES(?,?,?,?)").run(...play);
  return {store,salt,passwordHash,password,hash,token,boardToken,boardAuthor};
}
