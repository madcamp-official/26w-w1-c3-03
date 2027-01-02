import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("운영 대시보드의 날짜 눈금과 일별 표가 단일 날짜와 장기 조회에서도 표시된다", () => {
  const script = readFileSync(new URL("../admin-client.js", import.meta.url), "utf8");
  const html = readFileSync(new URL("../admin.html", import.meta.url), "utf8");
  function element() {
    return {
      children: [], style:{ getPropertyValue() {}, setProperty() {} }, setAttribute() {},
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      get firstChild() { return this.children[0]; },
      get lastChild() { return this.children.at(-1); },
      insertCell:element, createTHead:element, createTBody:element, insertRow:element,
    };
  }
  const nodes = new Map(Array.from(html.matchAll(/id="([^"]+)"/g), m => [m[1],element()]));
  nodes.get("metric").value = "rooms";
  const document = {getElementById:id=>nodes.get(id), createElement:element, querySelectorAll:()=>[], addEventListener(){}};
  const draw = runInNewContext(script.slice(0,script.lastIndexOf("load();")) + "draw", {document});
  for (const days of [7, 1, 365]) {
    const series = Array.from({length:days}, () => ({date:"2027-01-01",rooms:1,participants:2,
      signups:1,messages:4,completed:1,duration:1500}));
    draw({online:2,waiting:0,rooms:1,total:2,sessions:1,games:{},uptime:10,
      series,hours:Array(24).fill(0),plays:[{game:"balance",mode:"duel",plays:1}],totals:[]});
    assert.equal(nodes.get("dates").children.length,Math.min(days,7));
    assert.equal(nodes.get("history").children.length,days);
    assert.equal(nodes.get("todayMessages").textContent,"4");
  }
});
