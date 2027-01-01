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
  db.prepare("INSERT INTO rooms VALUES(?,?,NULL)").run(1,now-5000);
  db.prepare("INSERT INTO rooms VALUES(?,?,NULL)").run(2,now-1000);
  for(const [id,room,hash,name]of [[1,1,"1".repeat(64),"첫 고양이"],[2,1,"2".repeat(64),"둘째 고양이"],[3,2,"1".repeat(64),"첫 고양이"]])
    db.prepare("INSERT INTO participants VALUES(?,?,?,?)").run(id,room,hash,name);
  db.prepare("INSERT INTO messages VALUES(?,?,?,?,?)").run(1,1,1,"이전 검증용 가상 대화",now-4000);
  db.prepare("INSERT INTO messages VALUES(?,?,?,?,?)").run(2,1,2,"순서 검증",now-3000);
  db.prepare("UPDATE rooms SET ended_at=? WHERE id=1").run(now-2000);
  db.prepare("INSERT INTO admin_events VALUES(?,?,?,?,?)").run(1,now-900,"서버 CLI","grant","FixtureA");
  db.prepare("INSERT INTO client_errors VALUES(?,?,?,?,?,?,?,?)").run(1,now-800,"album",0,"test-build","other",0,0);
  db.prepare("INSERT INTO album_error_details VALUES(?,?,?,?,?)").run(1,"meet",503,"network",1);
  db.prepare("INSERT INTO server_events VALUES(?,?,?,?,?)").run(1,now-700,"db","save_message","TIMEOUT");
  return {store,salt,passwordHash,password,hash,token};
}
