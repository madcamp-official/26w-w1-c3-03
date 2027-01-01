import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrationPlan, snapshot } from "../db/dynamodb/migrate.mjs";
import { migrationFixture } from "./migration-fixture.mjs";

test("SQLite 일관된 백업과 결정적 이전 계획: Binary·참조·순서·집계·원본 보존",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"flowcat-migration-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const now=Date.now(),source=join(dir,"source.sqlite"),target=join(dir,"backup.sqlite");
  const fixture=migrationFixture(source,now);t.after(()=>fixture.store.close());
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
  assert.ok(messages[0].sk<messages[1].sk);
  assert.ok(messages.every(x=>plan.items.some(p=>p.pk===x.pk&&p.item.participantId===x.item.participantId&&p.item.entityType==="PARTICIPANT")));
  const totals=plan.items.find(x=>x.item.entityType==="ACHIEVEMENT_TOTALS").item;
  assert.equal(totals.clicks,7);assert.equal(totals.spins,3);assert.deepEqual(totals.secrets,new Set(["buffet"]));
  const metrics=plan.items.filter(x=>x.item.entityType==="METRIC").map(x=>x.item);
  assert.equal(metrics.reduce((n,x)=>n+(x.participants??0),0),2);
  assert.equal(metrics.reduce((n,x)=>n+(x.messages??0),0),2);
  assert.equal(metrics.reduce((n,x)=>n+(x.completed??0),0),1);
  assert.equal(plan.items.find(x=>x.item.entityType==="CLIENT_ERROR").item.reason,"network");
  await assert.rejects(snapshot(source,target),/new file/);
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
