import { useScreenBack } from "../useScreenBack";
import { go } from "../motion";
import { useRef, useState } from "react";
import type { useAlbum } from "../useAlbum";
import { Cat, CatPair, CatProvider, ReceiverArt } from "../Cats";
import { AccountScreen } from "./AccountScreen";
import { ClosetScreen } from "./ClosetScreen";
import { AchievementScreen } from "./AchievementScreen";
import "./album.css";
import "./collection.css";

import catalog from "../../../server/catalog.json";
const { cats } = catalog;

type Collection = ReturnType<typeof useAlbum>;

export function AlbumButton({ album, open, disabled }: { album: Collection; open: () => void; disabled: boolean }) {
  return <button className="album-link" onClick={open} disabled={disabled}>
    <img src="/cats/paw.svg" alt="" />냥이 도감
    <strong>{album.count} / {cats.length}</strong>
    {(album.fresh >= 0 || album.closet.fresh.length > 0) && <i role="img" aria-label="새 고양이 또는 보상 있음" />}
  </button>;
}

export function AlbumScreen({ album, home, start, initial = null, initialTab = "cats" }: { initialTab?: "cats" | "homeRecords" | "homeTitles" | "homeCloset"; initial?: number | null; album: Collection; home: () => void; start: () => void }) {
  const { entries, count, fresh, markRead } = album;
  const [selected, select] = useState<number | null>(initial);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const detail = selected !== null;
  const entry = detail ? entries[selected] : null;
  const back = () => detail ? go("back", () => select(null)) : home();
  const [tab, setTab] = useState<"cats" | "rewards" | "edit" | "records" | "homeRecords" | "homeTitles" | "homeCloset">(initialTab);
  const openRewards = () => setTab("rewards");
  const editing = tab === "edit" || tab === "homeCloset";
  const leaveCloset = tab === "homeCloset" ? home : openRewards;
  const loading = editing && !!album.sessionId && !album.closetReady;
  useScreenBack(tab === "cats" ? back : loading ? leaveCloset : undefined);
  const closet = album.closet;
  const nav = (edit: () => void) => <header className="collection-nav">
    <div><button aria-label="홈으로" onClick={home}>←</button><h1>냥이 도감</h1>
      <button onClick={edit}>냥이 옷장</button></div>
    <nav aria-label="도감 분류">
      <button aria-pressed={tab === "cats"} onClick={() => setTab("cats")}>만난 냥이　{count} / {cats.length}</button>
      <button aria-pressed={tab !== "cats"} onClick={() => setTab("rewards")}>
        소품 보상　{closet.rewards.filter(item => item.earned).length} / {closet.rewards.length}{closet.fresh.length > 0 && <i aria-label="새 보상" />}
      </button>
    </nav>
  </header>;
  if (tab === "records" || tab === "homeRecords" || tab === "homeTitles") return <AchievementScreen album={album}
    initialTab={tab === "homeTitles" ? "칭호" : undefined}
    backLabel={tab === "records" ? "도감으로" : "홈으로"}
    home={tab === "records" ? openRewards : home} openCloset={() => setTab("edit")} />;
  if (editing && !album.sessionId) return <AccountScreen closet home={leaveCloset} onLogin={album.login} />;
  if (loading) return <main className="closet"><button onClick={leaveCloset}>‹ {tab === "homeCloset" ? "홈으로" : "도감으로"}</button>
    <p role="status">{album.error || "옷장을 열고 있어요…"}</p></main>;
  if (tab !== "cats") return <ClosetScreen key={album.sessionId || "guest"} closet={closet}
    login={album.closetReady ? undefined : () => setTab("edit")} back={home} header={nav}
    records={() => setTab("records")} editing={editing} fromHome={tab === "homeCloset"} onRewards={openRewards} />;
  function show(index: number) {
    // 만난 고양이는 카드가 뒤집히며 열리므로 화면을 밀지 않는다.
    if (detail || entries[index]) select(index);
    else go("forward", () => select(index));
    if (entries[index]?.unread) markRead(index);
  }
  function step(delta: number) {
    if (selected !== null) show((selected + delta + cats.length) % cats.length);
  }
  const action = detail ? (entry ? "도감으로 돌아가기" : "랜덤으로 연결하기　→")
    : !count ? "첫 고양이 만나러 가기　→" : fresh >= 0 ? "새로 만난 " + cats[fresh][0] + " 보기　→" : "새 친구 만나러 가기　→";

  return <main className="page album">
    {detail ? <header className="collection-nav card-nav">
      <div><button aria-label="도감 목록으로" onClick={back}>←</button><h1>냥이 도감</h1>
        <button aria-label="이전 카드" onClick={() => step(-1)}>‹</button>
        <span aria-live="polite">{selected + 1} / {cats.length}</span>
        <button aria-label="다음 카드" onClick={() => step(1)}>›</button>
      </div>
    </header> : nav(() => setTab("edit"))}
    <div className="album-body" key={selected ?? "list"}
      onTouchStart={e => {
        const point = e.touches[0];
        touch.current = detail && e.touches.length === 1 ? { x: point.clientX, y: point.clientY } : null;
      }}
      onTouchCancel={() => { touch.current = null; }}
      onTouchEnd={e => {
        const origin = touch.current;
        touch.current = null;
        if (!origin) return;
        const dx = e.changedTouches[0].clientX - origin.x;
        const dy = e.changedTouches[0].clientY - origin.y;
        if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
      }}>
      {!detail ? <>
        <div className="album-heading"><h1>{count === cats.length ? "모두 만났어요!" : "만난 냥이들"}</h1><b>{count} / {cats.length}</b></div>
        <div className="album-progress">{cats.map(([name], i) => <i key={name} className={i < count ? "filled" : ""} />)}</div>
        {!count ? <div className="album-empty">
          <CatPair />
          <h2>첫 친구는 누구일까?</h2>
          <p>서로 한마디씩 주고받으면<br />여기에 고양이가 모여요.</p>
        </div> : <div className="album-grid">
          {cats.map(([name,, color], i) => <button key={name} onClick={() => show(i)}>
            <span className="album-face" style={{ background: entries[i] ? color : undefined }}>
              {entries[i] ? <CatProvider pair={i}><ReceiverArt /></CatProvider> : <svg className="hidden-cat" viewBox="0 0 60 56" aria-hidden="true">
                <path fill="currentColor" d="M8 23 7 5Q7 1 11 4L23 12Q30 10 37 12L49 4Q53 1 53 5L52 23C67 61 -7 61 8 23Z" />
                <path d="M25 25C25 17 40 19 33 27L30 30M30 36v.3" stroke="#f2f2e7" fill="none" strokeWidth="3.5" strokeLinecap="round" />
              </svg>}
            </span>
            {entries[i]?.unread && <b>NEW</b>}
            {entries[i] ? name : <small>No. {String(i + 1).padStart(2, "0")}</small>}
          </button>)}
        </div>}
      </> : entry ? <article className="album-card" style={{ background: cats[selected][2] }}>
        <div>CAT　No. {String(selected + 1).padStart(2, "0")}<b>수집 완료</b></div>
        <h1>{cats[selected][0]}</h1>
        <p className="pen">{cats[selected][1]}</p>
        <CatProvider pair={selected}><Cat variant="album-portrait" greeting="friend" label={cats[selected][0] + " · 놀기"} /></CatProvider>
        <footer>
          <div><small>처음 만난 날</small>{new Date(entry.first).toLocaleDateString("ko-KR")}</div>
          <div><small>만난 횟수</small>{entry.count}번</div>
        </footer>
      </article> : <div className="album-unknown">
        <h1>누구게?</h1><p>아직 만난 적 없는 친구예요.</p>
        <Cat variant="portrait" greeting="hidden" expression={6} label="숨은 고양이와 놀기" />
        <p>서로 한마디씩 주고받으면<br />만난 친구가 도감에 등록돼요.</p>
      </div>}
    </div>
    <button className="primary" onClick={entry ? back : !detail && fresh >= 0 ? () => show(fresh) : start}>{action}</button>
    <small role="status">{album.syncing ? "도감을 동기화하고 있어요…" : album.error || (album.username ? "도감은 내 계정에 저장돼요." : "로그인하면 이 도감을 계정에 합쳐요.")}</small>
  </main>;
}
