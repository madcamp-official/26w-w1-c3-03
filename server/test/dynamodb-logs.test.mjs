import assert from "node:assert/strict";
import { test } from "node:test";
import { createAdmin } from "../db/dynamodb/admin.mjs";

for(const [kind,capacity]of [["CLIENT",5000],["SERVER",100]]){
  test("DynamoDB "+kind+" 로그: 지연 쓰기가 최신 슬롯을 덮어쓰거나 오류 큐를 막지 않는다",async()=>{
    let slot,item;
    const conflict=Object.assign(new Error("conditional slot conflict"),{name:"ConditionalCheckFailedException"});
    const db={
      update:()=>({Update:{}}),
      put:(pk,sk,body,condition)=>{slot=sk;item=body;return {Put:{ConditionExpression:condition}};},
      single:async op=>{if(op.Update)return {Attributes:{next:7}};throw conflict;},
      get:async()=>({sequence:7+capacity,eventId:"newer"}),
    };
    await createAdmin(db).appendLog(kind,{created_at:Date.now(),kind:"runtime"});
    assert.equal(slot,"SLOT#0007");assert.equal(item.sequence,7);
    db.get=async()=>({sequence:7,eventId:item.eventId});
    await createAdmin(db).appendLog(kind,{created_at:Date.now(),kind:"runtime"});
    db.get=async()=>({sequence:7,eventId:"another-operation"});
    await assert.rejects(()=>createAdmin(db).appendLog(kind,{created_at:Date.now()}),error=>error===conflict);
  });
}
