import { GamepadIcon } from "./GamepadIcon";
import { closetImage } from "../ClosetArt";
import titles from "../../../server/titles.json";
import { useSecondsLeft } from "./useSecondsLeft";
import type { Again } from "../types";
import { useScreenBack } from "../useScreenBack";
import { closeSheet, go } from "../motion";
import { preloadLunch } from "../preload";
import { LunchScreen } from "./LunchScreen";
import { SoloScreen } from "./SoloScreen";
import { AccountScreen } from "./AccountScreen";
import { AchievementButton } from "./AchievementScreen";
import { Preview } from "./ClosetScreen";
import "./homeMenu.css";
import { BoardScreen, type BoardDraft } from "./BoardScreen";
import type { useAlbum } from "../useAlbum";
import { AlbumButton, AlbumScreen } from "./AlbumScreen";
import { Cat, CatArt, CatPair } from "../Cats";
import { useRef, useState } from "react";

function InlineDots() {
  return <span className="inline-dots" aria-hidden="true"><i /><i /><i /></span>;
}

export function Masthead() {
  return <header className="mast"><b>flow cat</b>1:1 익명 채팅</header>;
}

type StartScreenProps = {
  album: ReturnType<typeof useAlbum>;
  joining: boolean;
  notice: string;
  onStart: () => void;
};

export function StartScreen({ album, joining, notice, onStart }: StartScreenProps) {
  const [screen, changeScreen] = useState<"home" | "album" | "account" | "lunch" | "board" | "records" | "titles" | "closet" | "solo" | { boardDraft: BoardDraft }>("home");
  const setScreen = (next: typeof screen) => go(next === "home" ? "back" : "forward", () => changeScreen(next));
  const [dismissed, setDismissed] = useState(false);
  const { username, isAdmin, error: accountError, busy } = album;
  const menu = useRef<HTMLDialogElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => closeSheet(menu.current);
  const hasNew = !!album.sessionId && album.closet.fresh.length > 0;
  function visit(next: "records" | "titles" | "closet") {
    // Keep the history guard until the destination takes over on the next frame.
    go("forward", () => {
      setMenuOpen(false);
      changeScreen(next);
    });
  }
  const logoutDialog = useRef<HTMLDialogElement>(null);
  const [confirmingLogout, setConfirmingLogout] = useState(""); // 창이 닫히는 동안에도 보여 줄 아이디
  const [loggingOut, setLoggingOut] = useState(false);
  function openAccount() {
    if (!username) return setScreen("account");
    logoutDialog.current?.showModal();
    setConfirmingLogout(username);
  }
  function cancelLogout() {
    if (!loggingOut) closeSheet(logoutDialog.current);
  }
  async function logout() {
    if (loggingOut || !username) return;
    setLoggingOut(true);
    try {
      await album.logout();
    } finally {
      setLoggingOut(false);
      closeSheet(logoutDialog.current);
    }
  }
  useScreenBack(screen === "home" && (!notice || dismissed)
    ? menuOpen ? closeMenu : confirmingLogout ? cancelLogout : null
    : undefined);
  const [showHint, setHint] = useState(() => {
    try { return !localStorage.getItem("catline.played"); } catch { return true; }
  });
  function played() {
    setHint(false);
    try { localStorage.setItem("catline.played", "1"); } catch { /* private browsing */ }
  }
  if (notice && !dismissed) {
    return <Result title="연결이 끊겼어요" detail={notice} action="다시 연결하기"
      onStart={onStart} onHome={() => go("back", () => setDismissed(true))} joining={joining} />;
  }
  if (screen === "lunch") return <LunchScreen home={() => setScreen("home")}
    recruit={(name, place) => setScreen({ boardDraft: {
      category: "같이해요",
      title: `[${name}] 같이 가실 분 구해요!`,
      body: `룰렛으로 뽑은 오늘의 놀거리, ${name}!\n📍 ${place}\n\n가능한 시간을 댓글로 알려 주세요!`,
    } })} />;
  if (screen === "solo") return <SoloScreen home={() => setScreen("home")} />;
  if (screen === "board" || typeof screen === "object") return <BoardScreen
    initialDraft={screen === "board" ? undefined : screen.boardDraft} home={() => setScreen("home")} />;
  if (screen === "account") return <AccountScreen onLogin={album.login} home={() => setScreen("home")} />;
  if (screen === "album" || screen === "records" || screen === "titles" || screen === "closet") return <AlbumScreen
    initialTab={screen === "closet" ? "homeCloset" : screen === "records" ? "homeRecords" : screen === "titles" ? "homeTitles" : "cats"}
    album={album} home={() => setScreen("home")}
    start={() => go("forward", () => { changeScreen("home"); onStart(); })} />;
  return <main className="page home">
    <header className="mast">
      <button className="profile-open" disabled={joining || busy} aria-haspopup="dialog" onClick={() => {
        menu.current?.showModal();
        setMenuOpen(true);
      }}>
        <img src={closetImage("master")} alt="" />프로필
        {hasNew && <span role="img" aria-label="새 옷 있음" className="home-new" />}
      </button>
      <button className="account-open" disabled={joining || busy} aria-haspopup={username ? "dialog" : undefined} onClick={openAccount}>{username ? "로그아웃" : "로그인"}</button>
      <AlbumButton album={album} disabled={joining || busy} open={() => setScreen("album")} />
    </header>
    <div className="logo"><h1>몰입 냥이</h1><p className="pen">{showHint ? "나를 눌러 봐! ↘" : "저쪽엔 누가 있을까?"}</p></div>
    <CatPair onPlay={played} />
    <div className="home-actions">
      <p className="intro">몰입캠프에서 만나는 2분 익명 채팅</p>
    </div>
    <button className="primary" onClick={onStart} disabled={joining || busy}>
      {joining ? <>연결 중<InlineDots /></> : <>랜덤으로 연결하기
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 12h17m-7-7 7 7-7 7" />
        </svg>
      </>}
    </button>
    <nav className="home-shortcuts" aria-label="홈 바로가기">
      <button disabled={joining || busy} onClick={() => setScreen("board")}>
        <svg viewBox="0 0 40 36" aria-hidden="true" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round">
          <rect x="6" y="5" width="28" height="28" rx="5" fill="#fffef5"/>
          <path d="M12 15h16m-16 6h12m-12 6h7" />
          <rect x="13" y="2" width="14" height="7" rx="3" fill="#ffb49b" />
          <path fill="#ffcf77" d="m24 25 10-10q2-2 4 0t0 4L28 29l-6 2Z"/>
          <path d="m24 25 4 4m3-11 4 4"/>
        </svg>
        몰캠 게시판
      </button>
      <button onPointerEnter={preloadLunch} onFocus={preloadLunch} disabled={joining || busy} onClick={() => setScreen("lunch")}>
        <svg viewBox="0 0 40 36" aria-hidden="true" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
          <circle cx="20" cy="19" r="15" fill="#ffcf77"/>
          <path d="M20 19 7 11.5a15 15 0 0 1 13-7.5Zm0 0 13-7.5a15 15 0 0 1 0 15Zm0 0V34a15 15 0 0 1-13-7.5Z" fill="#fffef5"/>
          <circle cx="20" cy="19" r="4" fill="#fffef5"/>
          <path d="M15 2h10l-5 9Z" fill="#ff8878"/>
        </svg>
        룰렛
      </button>
      <button disabled={joining || busy} onClick={() => setScreen("solo")}><GamepadIcon />미니게임</button>
    </nav>
    <dialog className="home-menu" ref={menu} aria-labelledby="home-menu-title"
      onClose={() => setMenuOpen(false)}
      onCancel={event => { event.preventDefault(); closeMenu(); }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeMenu();
      }}>
      <header><h2 id="home-menu-title">내 프로필</h2><button aria-label="닫기" onClick={closeMenu}>×</button></header>
      <div className="home-identity">
        <Preview outfit={album.closet.outfit} />
        <span className="profile-title">{album.achievements.equipped ? "★ " + titles[album.achievements.equipped] : "칭호 없음"}</span>
        <b title={username || undefined}>{username ? "@" + username : "게스트"}</b>
      </div>
      <div className="home-options">
        <button disabled={joining || busy} onClick={() => visit("titles")}>
          <span className="menu-icon title-icon" aria-hidden="true">★</span>
          칭호 바꾸기
        </button>
        <AchievementButton album={album} disabled={joining || busy} open={() => visit("records")} />
        <button disabled={joining || busy} onClick={() => visit("closet")}>
          <span className="menu-icon"><img src={closetImage(album.sessionId ? "master" : "lock")} alt="" /></span>
          냥이 옷장
          {(!album.sessionId || hasNew) && <small>{hasNew ? "NEW" : "로그인"}</small>}
        </button>
      </div>
    </dialog>
    <small role="status">{notice || accountError || (isAdmin
      ? <a style={{ color: "inherit", fontWeight: 700 }} href="/api/auth/admin">{username}님 · 관리자 페이지 →</a>
      : username ? "" : "로그인 없이 시작해요.")}</small>
    <dialog ref={logoutDialog} aria-labelledby="logout-title" aria-describedby="logout-description"
      onCancel={event => { event.preventDefault(); cancelLogout(); }}
      onClose={() => setConfirmingLogout("")}>
      <h2 id="logout-title">로그아웃할까요?</h2>
      <p id="logout-description">{confirmingLogout}님 계정에서 로그아웃해요.<br />익명 채팅은 계속 이용할 수 있어요.</p>
      <button className="primary" disabled={loggingOut} onClick={cancelLogout}>취소</button>
      <button className="plain" disabled={loggingOut} onClick={logout}>{loggingOut ? "처리 중…" : "로그아웃"}</button>
    </dialog>
  </main>;
}

type ResultProps = {
  preferNew?: boolean;
  again?: (Again & { until: number }) | null;
  partner?: string;
  onAgain?: () => void;
  onDismiss?: () => void;
  duration?: string;
  discovery?: string;
  openCard?: () => void;
  title: string;
  detail: string;
  action?: string;
  finished?: boolean;
  waiting?: boolean;
  joining?: boolean;
  onStart: () => void;
  onHome: () => void;
};

export function Result({preferNew, again, partner, onAgain, onDismiss, duration, discovery, openCard, title, detail, action, finished, waiting, joining, onStart, onHome}: ResultProps) {
  useScreenBack(waiting ? undefined : onHome);
  const seconds = useSecondsLeft(again?.until);
  const active = again && seconds > 0;
  const sent = again?.state === "sent";
  const received = again?.state === "received";
  const note = !again ? detail : again.state === "closed" ? "다시 대화할 수 없어요."
    : !active ? "다시 대화할 시간이 지났어요." : null;
  return <main className={"page result" + (waiting ? " prolonged" : "") + (active ? " again" : "")}>
    <Masthead />
    <section role="status">
      <h1>{received && active ? "한 번 더 이야기할까요?" : title}</h1>
      <p>{duration && <>{duration} 동안 함께했어요.{note && <br />}</>}{note}</p>
    </section>
    <div>
      {(finished || duration) ? <Farewell /> :
        <Cat variant="portrait" label={waiting ? "대기 중인 고양이와 놀기" : "고양이와 놀기"} />}
      {discovery ? <button className="discovery" onClick={openCard}>
        <b>NEW</b> {discovery} 도감 카드 보기　→
      </button> : active ? null : <p className="pen">{finished ? "다음에 또 봐!" : waiting ? <>몰입 냥이<InlineDots />?</> : "몰입 냥이…?"}</p>}
    </div>
    {active && preferNew && !sent && !received ? <>
      <button className="primary" onClick={onStart}>새 상대 찾기</button>
      <nav aria-label="다른 선택">
        <button onClick={onAgain}>{partner}님과 2분 더 · {seconds}초</button>
        <button onClick={onHome}>홈으로</button>
      </nav>
    </> : active ? <>
      <section className="again-offer" aria-labelledby="again-title">
        <header>
          <h2 id="again-title" role="status">{received ? partner + "님의 2분 대화 요청"
            : sent ? partner + "님의 답을 기다려요" : partner + "님과 2분 더 대화할까요?"}</h2>
          <span role="timer" aria-label="응답 남은 시간">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
            </svg>{seconds}초
          </span>
        </header>
        <div className="again-actions">
          {received && <button className="again-secondary" onClick={onDismiss}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
            거절
          </button>}
          {sent ? <button className="again-secondary" onClick={onDismiss}>요청 취소</button> :
            <button className="again-primary" onClick={onAgain}>
              {received && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 12 5 5L20 6" /></svg>}
              {received ? "수락" : "한 번 더 요청하기"}
            </button>}
        </div>
      </section>
      <nav aria-label="다른 선택">
        <button onClick={onStart}>새 상대 찾기</button>
        <button onClick={onHome}>홈으로</button>
      </nav>
    </> : <>
      <button className="primary" disabled={joining} onClick={onStart}>
        {joining ? <>연결 중<InlineDots /></> : action ?? "새 상대 찾기"}
      </button>
      <button className="plain" onClick={onHome}>홈으로</button>
    </>}
  </main>;
}

function Farewell() {
  return <CatPair className="bye">{eyes => <>
    <CatArt expression={eyes ?? 2} describe />
    <svg className="bye-heart" viewBox="0 0 32 30" aria-hidden="true">
      <path d="M16 27C13 24 2 17 2 10C2 1 12 0 16 8C21 -1 31 3 30 11C29 17 21 24 16 27Z"
        fill="#ff8874" stroke="#28231e" strokeWidth="2.4" strokeLinejoin="round" />
    </svg>
  </>}</CatPair>;
}
