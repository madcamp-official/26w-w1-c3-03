import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishClient } from "../../scripts/publish-client.mjs";
import { startServer } from "./helpers.mjs";

test("기존 번들은 교체 시점부터 48시간 보존하며 잘못된 빌드는 공개하지 않는다", async t => {
  const root = mkdtempSync(join(tmpdir(), "flow-deploy-"));
  t.after(() => rmSync(root, {recursive:true,force:true}));
  const dist = join(root, "dist");
  const stage = join(root, "dist.next");
  const hour = 3600000;
  function release(version, hours, broken = false) {
    mkdirSync(join(stage,"assets"), {recursive:true});
    mkdirSync(join(stage,"cats","sets"), {recursive:true});
    writeFileSync(join(stage,"cats","sets","icon.svg"),version);
    writeFileSync(join(stage,"index.html"), `<script src="/assets/${version}.js"></script><link href="/assets/${version}.css">`);
    if (!broken) writeFileSync(join(stage,"assets",version + ".js"), version);
    writeFileSync(join(stage,"assets",version + ".css"), version);
    publishClient(root, hours * hour);
  }
  release("first",0);
  const {url} = await startServer(t,{staticDir:dist});
  const get = path => fetch(url + path);
  const old = await (await get("/")).text();
  release("second",100);
  release("third",147);
  assert.match(old,/first.js/);
  assert.match(await (await get("/")).text(),/third.js/);
  assert.equal(await (await get("/assets/first.js")).text(),"first");
  assert.equal(await (await get("/assets/first.css")).text(),"first");
  assert.equal(await (await get("/cats/sets/icon.svg")).text(),"third");
  release("fourth",148);
  assert.equal((await get("/assets/first.js")).status,404);
  assert.equal(existsSync(join(dist,"assets","second.js")),true);
  assert.throws(()=>release("incomplete",149,true),/Incomplete/);
  assert.match(readFileSync(join(dist,"index.html"),"utf8"),/fourth.js/);
});

test("브라우저 오류 수집은 형식, 크기, 요청 빈도와 보관 범위를 제한한다",async t=>{
  const {url,store}=await startServer(t);
  const path=url+"/api/client-errors";
  const report={kind:"timeout",retry:false,build:null,line:0,column:0};
  const send=(value,headers={})=>fetch(path,{
    method:"POST",headers:{"content-type":"application/json",...headers},body:JSON.stringify(value)
  });
  assert.equal((await fetch(path)).status,405);
  assert.equal((await send(report,{"content-type":"text/plain"})).status,415);
  assert.equal((await send(report,{"sec-fetch-site":"cross-site"})).status,403);
  assert.equal((await send("x".repeat(600))).status,413);
  assert.equal((await send(report)).status,204);
  const db=store.database;
  db.exec("UPDATE client_errors SET created_at=0");
  assert.equal((await send(report)).status,204);
  assert.equal(db.prepare("SELECT count(*) n FROM client_errors").get().n,1);
  db.exec("INSERT INTO client_errors SELECT 5002,created_at,kind,retry,build,browser,line,column_no FROM client_errors");
  assert.equal(db.prepare("SELECT count(*) n FROM client_errors").get().n,1);
  for (let i=0;i<117;i++) assert.equal((await send(report)).status,204);
  assert.equal((await send(report)).status,429);
  assert.equal((await fetch(url+"/api/auth/me")).status,200);
});
