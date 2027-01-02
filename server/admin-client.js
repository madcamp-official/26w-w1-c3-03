"use strict";
const el = id => document.getElementById(id);
const put = (id, value) => { el(id).textContent = value; };
const number = value => value.toLocaleString("ko-KR");
const kst = value => value ? new Date(value + 32400000).toISOString().slice(0,16).replace("T"," ") : "—";
function duration(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  return sec >= 3600 ? Math.floor(sec / 3600) + "시간 " + Math.floor(sec / 60) % 60 + "분"
    : sec >= 60 ? Math.floor(sec / 60) + "분 " + sec % 60 + "초" : sec + "초";
}
let view = "overview", page = 1, timer, request, noticeTimer;
let latest, selectedDay, selectedHour, target;
const tabs = document.querySelectorAll("[data-view]");
function message(text) {
  put("notice", text);
  el("notice").hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el("notice").hidden = true; }, 3500);
}
function row(...cells) {
  const tr = document.createElement("tr");
  for (const value of cells) tr.insertCell().textContent = value;
  return tr;
}
function drawBars(id, values, labels, index, select) {
  const chart = el(id);
  const max = Math.max(1, ...values);
  if (chart.children.length !== values.length) {
    chart.replaceChildren(...values.map(() => {
      const button = document.createElement("button");
      button.append(document.createElement("i"), document.createElement("span"));
      return button;
    }));
  }
  function highlight(i) {
    Array.from(chart.children).forEach((button, j) => button.setAttribute("aria-pressed", String(i === j)));
    select(i);
  }
  values.forEach((value, i) => {
    const button = chart.children[i];
    button.title = labels[i] + " · " + number(value);
    button.setAttribute("aria-label", button.title);
    const height = value / max * 80 + "%";
    button.firstChild.style.height = height;
    button.lastChild.style.bottom = height;
    button.lastChild.textContent = values.length <= 7 ? number(value) : "";
    button.onclick = () => highlight(i);
  });
  highlight(index);
}
const gameNames = {tic:"틱택토", gomoku:"오목", wheel:"메뉴 룰렛", baseball:"숫자야구", word:"단어 맞추기",
  profile:"상대 맞추기", darts:"다트", yacht:"요트 다이스"};
function drawPlays(plays) {
  const totals = Object.fromEntries(Object.keys(gameNames).map(game => [game, {duel:0, solo:0}]));
  for (const {mode, game, plays:n} of plays) if (totals[game]) totals[game][mode] += n;
  const rows = Object.entries(totals).map(([game, {duel, solo}]) => ({game, duel, solo, all:duel + solo})).sort((a,b) => b.all - a.all);
  const soloGames = ["tic","gomoku","baseball","word","darts","yacht"];
  el("playRows").replaceChildren(...rows.map(({game, duel, solo, all}) =>
    row(gameNames[game], number(duel), soloGames.includes(game) ? number(solo) : "—", number(all))));
  const sum = key => number(rows.reduce((total, item) => total + item[key], 0));
  put("playTotal", "대전 " + sum("duel") + "판 · 솔로 " + sum("solo") + "판");
}
function drawReport({series, hours, reportAt, plays}) {
  plays = plays.filter(item => Object.hasOwn(gameNames, item.game));
  for (const item of series) for (const mode of ["duel","solo"]) {
    item[mode] = plays.reduce((sum, play) => sum + (play.day === item.date && play.mode === mode ? play.plays : 0), 0);
  }
  drawPlays(plays);
  el("totals").replaceChildren(gameTable(latest.totals));
  const today = series.at(-1);
  put("todayRooms", number(today.rooms));
  put("todayMessages", number(today.messages));
  put("todayPeople", number(today.participants));
  put("todaySignups", number(today.signups));
  const labels = series.map(item => item.date.slice(5).replace("-", "/"));
  const index = series.findIndex(item => item.date === selectedDay);
  const metric = el("metric").value;
  drawBars("daily", series.map(item => item[metric]), labels, index < 0 ? series.length - 1 : index, i => {
    const item = series[i];
    selectedDay = item.date;
    put("dayDetail", labels[i] + "  ·  방 " + number(item.rooms) + "개  ·  메시지 " + number(item.messages) +
      "개  ·  참여 " + number(item.participants) + "명  ·  가입 " + number(item.signups) +
      "명  ·  대전 게임 " + number(item.duel) + "판  ·  솔로 게임 " + number(item.solo) + "판");
  });
  const tickCount = Math.min(7, labels.length);
  const ticks = Array.from({length:tickCount}, (_, i) => labels[Math.round(i * (labels.length - 1) / Math.max(1, tickCount - 1))]);
  const scroll = el("dailyScroll");
  const width = labels.length * 10 + "px";
  if (scroll.style.getPropertyValue("--chart-width") !== width) {
    scroll.style.setProperty("--chart-width", width);
    scroll.scrollLeft = scroll.scrollWidth;
  }
  el("dates").replaceChildren(...ticks.map(label => {
    const span = document.createElement("span");
    span.textContent = label;
    return span;
  }));
  const peak = hours.indexOf(Math.max(...hours));
  put("peak", hours[peak] ? "선택한 " + series.length + "일 최다 매칭 · " + peak + "시 (" + number(hours[peak]) + "개)" : "해당 기간 매칭 없음");
  drawBars("hours", hours, hours.map((_, i) => i + "시"), selectedHour ?? peak, i => {
    put("hourDetail", i + "시 ~ " + i + "시 59분  ·  채팅방 " + number(hours[i]) + "개");
  });
  Array.from(el("hours").children).forEach((button, i) => {
    const choose = button.onclick;
    button.onclick = () => { selectedHour = i; choose(); };
  });
  const total = series.reduce((sum, item) => sum + item.rooms, 0);
  put("period", series[0].date + " ~ " + today.date + " · 채팅방 " + number(total) +
    "개 · 종료 " + number(series.reduce((sum, item) => sum + item.completed, 0)) + "개");
  el("history").replaceChildren(...series.slice().reverse().map(item => row(item.date, number(item.rooms),
    number(item.participants), number(item.messages), number(item.completed), item.completed ? duration(item.duration / item.completed) : "—",
    number(item.signups), number(item.duel), number(item.solo))));
  el("export").disabled = false;
}
el("export").onclick = () => {
  if (!latest?.series) return;
  const lines = ["날짜(KST),채팅방,참여자,메시지,종료된 방,평균 대화 시간(초),신규 가입,대전 게임,솔로 게임"];
  for (const item of latest.series) lines.push([item.date, item.rooms, item.participants, item.messages,
    item.completed, item.completed ? Math.round(item.duration / item.completed / 1000) : "", item.signups, item.duel, item.solo].join(","));
  const link = document.createElement("a");
  link.download = "flowcat-" + latest.series[0].date + "_" + latest.series.at(-1).date + ".csv";
  link.href = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\r\n")], {type:"text/csv;charset=utf-8"}));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
const pages = {}, range = {};
let roomFilter = "", detailRequest;
const stamp = time => kst(time) + ":" + String(new Date(time).getSeconds()).padStart(2,"0");

el("range").onsubmit = event => {
  event.preventDefault();
  const from = el("from").value, to = el("to").value;
  const span = Date.parse(to) - Date.parse(from);
  if (!(span >= 0 && span < 366 * 86400000)) return message("시작일부터 최대 366일까지 선택하세요.");
  Object.assign(range, {from, to});
  selectedDay = selectedHour = null;
  el("export").disabled = true;
  load();
};
function searchRooms(value) {
  roomFilter = value;
  pages.archive = 1;
  load();
}
el("roomSearch").onsubmit = event => { event.preventDefault(); searchRooms(el("roomNumber").value); };
el("roomSearch").onreset = () => searchRooms("");

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function buttonFor(label, click) {
  const button = node("button", label);
  button.onclick = click;
  return button;
}
function paginate(nav, {page, pages, count}, select) {
  const prev = buttonFor("이전", () => select(page - 1));
  const next = buttonFor("다음", () => select(page + 1));
  prev.disabled = page <= 1;
  next.disabled = page >= pages;
  nav.replaceChildren(prev, node("small", number(count) + "건 · " + page + " / " + pages), next);
}
function table(headers, rows) {
  const box = node("div", undefined, "tablebox");
  const table = node("table");
  const tr = table.createTHead().insertRow();
  tr.append(...headers.map(label => node("th", label)));
  table.createTBody().append(...rows);
  box.append(table);
  return box;
}
function gameTable(totals) {
  return table(["게임","시작","승","패","무승부","중단"], totals.map(stats =>
    row(gameNames[stats.kind], ...["plays","wins","losses","draws","interrupted"].map(key =>
      stats.kind === "wheel" && !["plays","interrupted"].includes(key) ? "—" : number(stats[key])))));
}
function drawProfile({usage, totals, goals, album, titles}) {
  const count = album.filter(item => item.encounters).length;
  const earned = titles.filter(item => item.earned).length;
  el("contents").replaceChildren(
    node("h3", "로그인 중 누적 이용량 · 종료된 방 기준"),
    node("p", usage ? "참여 " + number(usage.rooms) + "회 · 보낸 메시지 " + number(usage.messages) +
      "개 · 종료된 방 이용 시간 " + duration(usage.duration) : "집계 시작 이후 참여 기록이 없습니다.", "detail"),
    gameTable(totals),
    node("p", "이용량과 전적은 집계 시작 이후 기록입니다. 아래 업적은 동기화된 기존 기록도 포함합니다."),
    node("h3", "기본 업적"),
    table(["항목","누적","달성 단계","단계별 목표"], goals.map(g => row(g.title, number(g.value),
      g.levels.filter(n => n <= g.value).length + " / " + g.levels.length, g.levels.join(" · ")))),
    node("h3", "고양이 도감 · " + count + " / " + album.length),
    table(["고양이","만남","첫 만남","확인 상태"], album.map(cat => row(cat.name, number(cat.encounters),
      kst(cat.first_met), !cat.encounters ? "미발견" : cat.unread ? "미확인" : "확인"))),
    node("h3", "칭호와 도전 과제 · " + earned + " / " + titles.length),
    table(["칭호","상태","획득 조건"], titles.map(t => row(t.name, t.earned ? "획득" :
      t.target ? t.value + " / " + t.target : "미획득", t.detail))),
  );
}
function closeDetails() {
  detailRequest?.abort();
  el("inspect").close();
  el("contents").replaceChildren();
  put("inspectTitle", "");
}
el("dismiss").onclick = closeDetails;
el("inspect").oncancel = closeDetails;
async function inspect(user) {
  detailRequest?.abort();
  const task = detailRequest = new AbortController();
  const params = new URLSearchParams({view:"profile", user});
  put("inspectTitle", user + " · 회원 상세");
  put("contents", "불러오는 중…");
  const dialog = el("inspect");
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  try {
    const response = await fetch("/api/auth/admin/dashboard?" + params, {
      signal:task.signal, cache:"no-store", headers:{"X-Flow-Admin":"1"},
    });
    if (response.status === 401 || response.status === 403) return exit();
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (task.signal.aborted) return;
    drawProfile(data);
  } catch {
    if (!task.signal.aborted) put("contents", "상세 정보를 불러오지 못했습니다. 다시 시도하세요.");
  }
}

function drawMembers(data) {
  page = data.page;
  put("count", number(data.count) + "명");
  put("page", page + " / " + data.pages);
  el("prev").disabled = page <= 1;
  el("next").disabled = page >= data.pages;
  el("empty").hidden = data.count > 0;
  const focus = document.activeElement?.dataset.user;
  el("users").replaceChildren(...data.members.map(member => {
    const tr = row(member.username, "", kst(member.registered_at).slice(0,10), kst(member.last_login), member.sessions, "—");
    const role = document.createElement("span");
    role.textContent = member.admin ? "관리자" : "회원";
    if (member.admin) role.className = "admin";
    tr.cells[1].append(role);
    const detail = buttonFor("상세", () => inspect(member.username));
    detail.dataset.user = member.username;
    tr.cells[5].replaceChildren(detail);
    if (!member.admin && member.sessions) {
      const button = document.createElement("button");
      button.dataset.user = "revoke-" + member.username;
      button.className = "danger";
      button.textContent = "세션 종료";
      button.onclick = () => openDialog(member.username);
      tr.cells[5].append(button);
    }
    return tr;
  }));
  if (focus) Array.from(el("users").querySelectorAll("button")).find(b => b.dataset.user === focus)?.focus({preventScroll:true});
}
function draw(data) {
  latest = data;
  put("actor", data.actor);
  for (const id of ["online","waiting","rooms","total"]) put(id, number(data[id]));
  put("sessions", "유효 세션 " + number(data.sessions) + "개");
  put("waitTime", data.queuedAt ? "최장 대기 " + duration(data.now - data.queuedAt) : "대기 없음");
  put("roomTime", data.oldestRoom ? "최장 진행 " + duration(data.now - data.oldestRoom) : "진행 중인 방 없음");
  const warning = data.draining ? "배포 준비 중입니다. 기존 대화가 끝날 때까지 새 매칭을 보류합니다."
    : data.queuedAt && data.now - data.queuedAt >= 60000 ? "1분 이상 기다리는 사용자가 있습니다."
    : data.mock ? "개발용 모의 서버입니다. 가상 채팅은 일별 기록에 저장되지 않습니다." : "";
  put("warning", warning);
  el("warning").hidden = !warning;
  if (view === "members") return drawMembers(data);
  if (data.paging) paginate(el(view + "Nav"), data.paging, n => { pages[view] = n; load(); });
  if (view === "archive") {
    el("records").replaceChildren(...data.records.map(item =>
      row(item.id, stamp(item.started_at), item.ended_at ? stamp(item.ended_at) : "종료 기록 없음",
        item.names, number(item.messages))));
    return;
  }
  if (view === "health") {
    const mib = bytes => (bytes / 1048576).toFixed(1) + " MiB";
    put("healthMode", data.draining ? "배포 준비 중" : "서버 응답 정상");
    put("healthStats", "가동 " + duration(data.uptime * 1000) + " · 메모리 " + mib(data.rss)
      + " · DB 조회 정상 · " + (data.storageType === "dynamodb" ? "DynamoDB" : "DB 크기 " + mib(data.dbBytes)));
    put("healthProxy", "현재 요청의 로그인 제한 기준 · " + (data.forwarded ? "프록시가 전달한 접속 IP" : "직접 연결 IP"));
    put("healthPending", data.unsaved ? "DB에 저장하지 못한 오류 " + data.unsaved + "건은 메모리에 보관 중입니다." : "");
    el("failures").replaceChildren(...data.failures.map(e => row(kst(e.created_at),
      e.area === "db" ? "데이터베이스" : "서버", e.operation, e.code)));
    el("noFailures").hidden = data.failures.length > 0;
    return;
  }
  if (view === "errors") {
    const names = { script:"JS 로드 실패", style:"CSS 로드 실패", startup:"앱 시작 실패", timeout:"첫 화면 지연",
      runtime:"스크립트 실행", render:"화면 렌더링", promise:"비동기 처리", session:"로그인 상태 조회", album:"도감 동기화",
      achievement:"업적 저장", account:"계정 요청", queue:"매칭 등록 지연" };
    const counts = data.errorCounts.map(({kind,n}) => names[kind] + " " + number(n) + "건");
    put("errorCounts", "최근 24시간 · " + (counts.join(" · ") || "0건"));
    const operations = {load:"조회", meet:"만남 저장", read:"읽음 처리"};
    const reasons = {network:"연결 실패", timeout:"시간 초과", http:"요청 실패", response:"응답 형식 오류"};
    const detail = e => e.operation ? [operations[e.operation], reasons[e.reason],
      e.status ? "HTTP " + e.status : "응답 없음", "재시도 " + e.retries + "회"].join(" · ") : "—";
    el("errorRows").replaceChildren(...data.errors.map(e => row(
      kst(e.created_at) + ":" + String(new Date(e.created_at).getSeconds()).padStart(2,"0"),
      names[e.kind], detail(e), e.browser, e.build ?? "—", e.line ? e.line + " · " + e.column_no : "—",
      e.retry ? "자동 재시도 후" : "첫 시도")));
    el("noErrors").hidden = data.errors.length > 0;
    return;
  }
  if (view === "security") {
    const names = {grant:"관리자 지정", demote:"권한 회수", revoke:"세션 종료", password:"비밀번호 변경",
      delete_post:"게시글 삭제", delete_comment:"댓글 삭제"};
    el("events").replaceChildren(...data.events.map(e => row(kst(e.created_at), e.actor, names[e.action], e.target)));
    el("noEvents").hidden = data.events.length > 0;
    return;
  }
  const games = Object.values(data.games).reduce((sum,n) => sum + n, 0);
  for (const id of ["tic","gomoku","wheel","baseball","word","profile","darts","yacht"]) put(id, (data.games[id] ?? 0) + "개");
  put("talking", data.rooms - games + "개");
  put("mode", data.draining ? "매칭 보류" : "매칭 가능");
  put("uptime", duration(data.uptime * 1000));
  put("runtime", "게임 중인 방 " + games + "개 · 전체 " + data.rooms + "개");
  drawReport(data);
}
function clearPrivate() {
  closeDetails();
  for (const id of ["totals","records","archiveNav","securityNav","errorsNav"]) el(id).replaceChildren();
  for (const id of ["healthMode","healthStats","healthProxy","healthPending","failures"]) put(id, "");
  el("noFailures").hidden = true;
  el("errorRows").replaceChildren();
  put("errorCounts", "");
  el("noErrors").hidden = true;
  latest = null;
  for (const id of ["users","events","history","daily","hours","actor","dayDetail","hourDetail","peak","period","playRows","playTotal","runtime","count","page","warning","waitTime","roomTime","sessions","mode","dates"]) put(id,"");
  for (const id of ["online","waiting","rooms","total","todayRooms","todayMessages","todayPeople","todaySignups","uptime","talking","tic","gomoku","wheel","baseball","word","profile","darts","yacht"]) put(id,"–");
  for (const id of ["export","prev","next"]) el(id).disabled = true;
  for (const id of ["warning","empty","noEvents","notice"]) el(id).hidden = true;
}
function exit() {
  clearPrivate();
  location.replace("/");
}
function schedule() {
  clearTimeout(timer);
  const delay = Number(el("interval").value);
  if (!document.hidden && delay) timer = setTimeout(load, delay * 1000);
}
async function load() {
  clearTimeout(timer);
  request?.abort();
  const task = request = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; task.abort(); }, 12000);
  const params = new URLSearchParams({view});
  if (view === "members") {
    params.set("page", page);
    for (const id of ["filter","sort","query"]) params.set(id === "query" ? "q" : id, el(id).value.trim());
  } else if (view === "overview") {
    if (el("days").value === "custom") {
      params.set("from", range.from);
      params.set("to", range.to);
    } else params.set("days", el("days").value);
  } else {
    params.set("page", pages[view] ?? 1);
    if (view === "archive" && roomFilter) params.set("room", roomFilter);
  }
  try {
    const response = await fetch("/api/auth/admin/dashboard?" + params, {
      signal: task.signal,
      cache:"no-store",
    });
    if ([401,403].includes(response.status)) return exit();
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (task.signal.aborted) return;
    draw(data);
    el("status").className = "live";
    put("status", kst(data.now) + ":" + String(new Date(data.now).getSeconds()).padStart(2,"0") + " 기준 · 한국 시간");
  } catch {
    if (task !== request || (task.signal.aborted && !timedOut)) return;
    clearPrivate();
    el("status").className = "error";
    put("status", timedOut ? "서버 응답이 지연됩니다. 다시 시도해 주세요." : "조회 실패 · 서버와 DB 상태를 확인해 주세요.");
  } finally { clearTimeout(timeout); }
  schedule();
}
for (const tab of tabs) tab.onclick = () => {
  closeDetails();
  view = tab.dataset.view;
  for (const button of tabs) {
    const active = button.dataset.view === view;
    button.setAttribute("aria-pressed", String(active));
    el(button.dataset.view).hidden = !active;
  }
  load();
};
el("prev").onclick = () => { page = Math.max(1, page - 1); load(); };
el("next").onclick = () => { page++; load(); };
el("refresh").onclick = load;
el("interval").onchange = load;
el("metric").onchange = () => { if (latest?.series) drawReport(latest); };
el("days").onchange = () => {
  el("range").hidden = el("days").value !== "custom";
  if (!el("range").hidden) {
    const today = kst(latest?.now ?? Date.now()).slice(0,10);
    el("to").max = el("from").max = today;
    el("from").value = range.from = latest?.series?.[0].date ?? today;
    el("to").value = range.to = latest?.series?.at(-1).date ?? today;
  }
  selectedDay = selectedHour = null;
  el("export").disabled = true;
  load();
};
for (const id of ["filter","sort"]) el(id).onchange = () => { page = 1; load(); };
el("query").oninput = () => {
  request?.abort();
  clearTimeout(timer);
  page = 1;
  timer = setTimeout(load, 250);
};
async function post(action, body) {
  const task = new AbortController();
  const timeout = setTimeout(() => task.abort(), 10000);
  try {
    const response = await fetch("/api/auth/" + action, {
      method:"POST", headers:{"Content-Type":"application/json","X-Flow-Admin":"1"},
      body:JSON.stringify(body), signal:task.signal,
    });
    if (response.status === 401) return exit();
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  } catch (error) {
    if (task.signal.aborted) throw new Error("응답이 지연됩니다. 처리 결과를 확인해 주세요.");
    throw error;
  } finally { clearTimeout(timeout); }
}
el("logout").onclick = async () => {
  try {
    await post("logout", {});
    try {
      localStorage.removeItem("catline.album.v1");
      localStorage.removeItem("catline.achievements.v1");
    } catch { /* Storage may be disabled. */ }
    if (typeof BroadcastChannel === "function") {
      const session = new BroadcastChannel("catline.session");
      session.postMessage("logout");
      session.close();
    }
    exit();
  }
  catch { message("로그아웃하지 못했습니다. 다시 시도하세요."); }
};
function openDialog(username) {
  target = username;
  put("feedback","");
  el("confirm").reset();
  el("passwords").hidden = !!target;
  for (const input of el("passwords").querySelectorAll("input")) input.disabled = !!target;
  put("title", target ? "로그인 세션을 종료할까요?" : "내 비밀번호 변경");
  put("description", target ? target + "님의 모든 기기에서 로그인 권한이 만료되고, 매칭을 기다리는 중이면 바로 취소됩니다. 계정과 진행 중인 익명 채팅은 유지됩니다."
    : "변경 후 모든 기기에서 다시 로그인해야 합니다.");
  put("submit", target ? "세션 종료" : "변경 후 로그아웃");
  el("modal").showModal();
}
el("change").onclick = () => openDialog(null);
el("cancel").onclick = () => el("modal").close();
el("modal").onclose = () => el("confirm").reset();
el("confirm").onsubmit = async event => {
  event.preventDefault();
  if (!target && el("nextPass").value !== el("again").value) return put("feedback","새 비밀번호가 일치하지 않습니다.");
  el("submit").disabled = true;
  try {
    if (target) {
      const result = await post("admin/revoke", {username:target});
      el("modal").close();
      message(result.removed + "개 세션을 종료했습니다.");
      load();
    } else {
      await post("admin/password", {current:el("current").value, next:el("nextPass").value});
      exit();
    }
  } catch (error) {
    put("feedback", error.message || "다시 시도하세요.");
  } finally {
    el("submit").disabled = false;
  }
};
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return load();
  clearTimeout(timer);
  request?.abort();
  el("modal").close();
  clearPrivate();
});
load();
