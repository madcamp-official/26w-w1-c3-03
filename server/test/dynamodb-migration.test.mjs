import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrationPlan, snapshot } from "../db/dynamodb/migrate.mjs";
import { migrationFixture } from "./migration-fixture.mjs";

test("SQLite 일관된 백업과 결정적 이전 계획: Binary·참조·순서·집계·원본 보존",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"flowcat-migration-"));
  const now=Date.now(),source=join(dir,"source.sqlite"),target=join(dir,"backup.sqlite");
  const fixture=migrationFixture(source,now);
  t.after(()=>{
    fixture.store.close();
    rmSync(dir,{recursive:true,force:true});
  });
  await assert.rejects(()=>Promise.resolve().then(()=>migrationPlan(source)),/WAL/);
  const saved=await snapshot(source,target),before=readFileSync(target);
  const plan=migrationPlan(target,{now,preserveSessions:true});
  assert.equal(plan.sha256,saved.sha256);
  assert.deepEqual(plan,migrationPlan(target,{now,preserveSessions:true}));
  assert.deepEqual(readFileSync(target),before);
  const profile=plan.items.find(x=>x.item.entityType==="ACCOUNT").item;
  assert.deepEqual(Buffer.from(profile.salt),fixture.salt);
  assert.deepEqual(Buffer.from(profile.passwordHash),fixture.passwordHash);
  assert.equal(profile.username,"FixtureA");assert.equal(profile.isAdmin,true);
  assert.equal(plan.items.filter(x=>x.item.entityType==="SESSION").length,1);
  assert.equal(migrationPlan(target,{now}).items.filter(x=>x.item.entityType==="SESSION").length,0);
  const rooms=plan.items.filter(x=>x.item.entityType==="ROOM");
  assert.equal(rooms.find(x=>x.item.legacyId===2).item.status,"INTERRUPTED");
  assert.equal(rooms.find(x=>x.item.legacyId===2).item.endedAt,null);
  const messages=plan.items.filter(x=>x.item.entityType==="MESSAGE");
  assert.equal(messages.length,0);
  assert.equal(rooms.reduce((sum,room)=>sum+room.item.messageCount,0),2);
  const totals=plan.items.find(x=>x.item.entityType==="ACHIEVEMENT_TOTALS").item;
  assert.equal(totals.clicks,7);assert.equal(totals.spins,3);assert.deepEqual(totals.secrets,new Set(["buffet"]));
  const metrics=plan.items.filter(x=>x.item.entityType==="METRIC").map(x=>x.item);
  assert.equal(metrics.reduce((n,x)=>n+(x.participants??0),0),2);
  assert.equal(metrics.reduce((n,x)=>n+(x.messages??0),0),2);
  assert.equal(metrics.reduce((n,x)=>n+(x.completed??0),0),1);
  assert.equal(plan.items.find(x=>x.item.entityType==="CLIENT_ERROR").item.reason,"network");
  const posts=plan.items.filter(x=>x.item.entityType==="BOARD_POST");
  const comments=plan.items.filter(x=>x.item.entityType==="BOARD_COMMENT");
  assert.deepEqual(posts.map(x=>x.item.id),[1,9,20]);assert.deepEqual(comments.map(x=>x.item.id),[2,21]);
  assert.equal(posts.find(x=>x.item.id===1).item.replies,1);
  assert.ok(comments.every(x=>x.pk==="BOARD#POST#"+x.item.parent));
  assert.equal(plan.items.find(x=>x.item.entityType==="BOARD_SEQUENCE").item.next,21);
  assert.equal(posts[0].item.author,fixture.boardAuthor);
  assert.equal(posts[0].item.reaction_heart,2);assert.equal(posts[0].item.reaction_zzz,1);
  assert.equal(comments[1].item.reaction_ok,1);
  const reactions=plan.items.filter(x=>x.item.entityType==="BOARD_REACTION");
  assert.deepEqual(reactions.map(x=>[x.pk,x.item.entry,x.item.emojis.length]).sort(),
    [["BOARD#POST#1",1,1],["BOARD#POST#1",1,2],["BOARD#POST#20",21,1]]);
  assert.equal(plan.items.find(x=>x.pk==="DAILY#WORDS"&&x.sk==="2027-01-10").item.word,"수박");
  const plays=plan.items.filter(x=>x.item.entityType==="DAILY_PLAY").map(x=>x.item);
  assert.deepEqual(plays.map(x=>[x.username,x.guesses.length,x.solvedAt,x.version]),[["FixtureA",2,now-100,1],[null,0,null,1],[null,1,now-200,1]]);
  assert.deepEqual(plays.map(x=>x.name),[undefined,undefined,"졸린 냥이"]);
  const link=plan.items.find(x=>x.item.entityType==="DAILY_ACCOUNT");
  assert.deepEqual([link.pk,link.sk,link.item.browser],["DAILY#2027-01-10","ACCOUNT#fixturea","1".repeat(64)]);
  const scores=plan.items.filter(x=>x.item.entityType==="GAME_SCORE").map(x=>[x.pk,x.sk,x.item.name,x.item.member,x.item.score,x.item.createdAt]);
  assert.deepEqual(scores.sort(),[["RANKING#darts","SCORE#browser:"+"3".repeat(64)+":치즈","치즈",false,120,now-80],["RANKING#yacht","SCORE#account:fixturea","FixtureA",true,210,now-90]]);
  assert.deepEqual(plan.items.filter(x=>x.item.entityType==="GAME_PLAY").map(x=>[x.pk,x.sk,x.item.mode,x.item.game,x.item.plays]).sort(),
    [["PLAYS#2027-01-10","duel#yacht","duel","yacht",3],["PLAYS#2027-01-10","solo#yacht","solo","yacht",5]]);
  await assert.rejects(snapshot(source,target),/new file/);
});

test("게시판의 고아 댓글·잘못된 부모 관계는 이전을 거절한다",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"flowcat-board-invalid-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const source=join(dir,"source.sqlite"),target=join(dir,"backup.sqlite"),now=Date.now();
  const fixture=migrationFixture(source,now);
  fixture.store.database.prepare("UPDATE board_entries SET parent=2 WHERE id=21").run();
  fixture.store.close();await snapshot(source,target);
  assert.throws(()=>migrationPlan(target,{now}),/board parent/);
});

test("지원하지 않는 운영 스키마를 발견하면 조용히 버리지 않고 이전을 중단한다",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"flowcat-migration-schema-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const now=Date.now(),source=join(dir,"source.sqlite"),target=join(dir,"backup.sqlite");
  const fixture=migrationFixture(source,now);
  fixture.store.database.exec("ALTER TABLE accounts ADD COLUMN unknown_field TEXT");
  fixture.store.close();
  await snapshot(source,target);
  assert.throws(()=>migrationPlan(target,{now}),/columns differ/);
});

test("게시판이 없는 과거 16테이블 스냅샷도 지원하되 다른 미등록 테이블은 거절한다",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"flowcat-board-legacy-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const now=Date.now(),source=join(dir,"source.sqlite"),target=join(dir,"legacy.sqlite");
  const fixture=migrationFixture(source,now);
  try {
    fixture.store.database.exec("DROP TABLE daily_names; DROP TABLE game_scores; DROP TABLE game_plays; DROP TABLE daily_plays; DROP TABLE daily_words; DROP TABLE board_reactions; DELETE FROM board_entries; DROP TABLE board_entries");
    await snapshot(source,target);
    const plan=migrationPlan(target,{now});
    assert.equal(plan.sourceCounts.board_reactions,0);
    assert.equal(plan.sourceCounts.board_entries,0);
    assert.equal(plan.sourceCounts.daily_plays,0);
    assert.equal(plan.items.find(x=>x.item.entityType==="BOARD_SEQUENCE").item.next,0);
    fixture.store.database.exec("CREATE TABLE unknown_data(id INTEGER)");
    const unsupported=join(dir,"unsupported.sqlite");await snapshot(source,unsupported);
    assert.throws(()=>migrationPlan(unsupported,{now}),/schema differs/);
  }finally{fixture.store.close();}
});
