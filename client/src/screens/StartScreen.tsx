import titles from "../../../server/titles.json";
import { useSecondsLeft } from "./useSecondsLeft";
import type { Again } from "../types";
import { useScreenBack } from "../useScreenBack";
import { closeSheet, go } from "../motion";
import { preloadLunch } from "../preload";
import { LunchScreen } from "./LunchScreen";
import { AccountScreen } from "./AccountScreen";
import { AchievementButton, AchievementScreen } from "./AchievementScreen";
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
  const [screen, changeScreen] = useState<"home" | "album" | "account" | "lunch" | "achievements">("home");
  const setScreen = (next: typeof screen) => go(next === "home" ? "back" : "forward", () => changeScreen(next));
  const [dismissed, setDismissed] = useState(false);
  const { username, isAdmin, error: accountError, busy } = album;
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
    ? confirmingLogout ? cancelLogout : null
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
  if (screen === "lunch") return <LunchScreen home={() => setScreen("home")} />;
  if (screen === "achievements") return <AchievementScreen album={album} home={() => setScreen("home")} />;
  if (screen === "account") return <AccountScreen onLogin={album.login} home={() => setScreen("home")} />;
  if (screen === "album") return <AlbumScreen album={album} home={() => setScreen("home")}
    start={() => go("forward", () => { changeScreen("home"); onStart(); })} />;
  return <main className="page home">
    <header className="mast">
      <div className="home-identity">
        <b title={username || undefined}>{username ? "@" + username : "게스트"}</b>
        {album.achievements.equipped && <span>★ {titles[album.achievements.equipped]}</span>}
      </div>
      <button className="account-open" disabled={joining || busy} aria-haspopup={username ? "dialog" : undefined} onClick={openAccount}>{username ? "로그아웃" : "로그인"}</button>
      <AlbumButton album={album} disabled={joining || busy} open={() => setScreen("album")} />
    </header>
    <div className="logo"><h1>몰입 냥이</h1><p className="pen">{showHint ? "나를 눌러 봐! ↘" : "저쪽엔 누가 있을까?"}</p></div>
    <CatPair onPlay={played} />
    <div className="home-actions">
      <p className="intro">몰입캠프에서 만나는 2분 익명 채팅</p>
      <div className="home-links">
        <button className="lunch-open" onPointerEnter={preloadLunch} onFocus={preloadLunch} disabled={joining || busy} onClick={() => setScreen("lunch")}>
          <img draggable={false} src="/lunch/chef.svg" alt="" />오늘 뭐 먹지? 룰렛<span aria-hidden="true">›</span>
        </button>
        <AchievementButton album={album} disabled={joining || busy} open={() => setScreen("achievements")} />
      </div>
    </div>
    <button className="primary" onClick={onStart} disabled={joining || busy}>
      {joining ? <>연결 중<InlineDots /></> : "랜덤으로 연결하기　→"}
    </button>
    <small role="status">{notice || accountError || (isAdmin
      ? <a style={{ color: "inherit", fontWeight: 700 }} href="/api/auth/admin">{username}님 · 관리자 페이지 →</a>
      : username ? "대화는 서버에 저장돼요." : "로그인 없이 시작해요. 대화는 서버에 저장돼요.")}</small>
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

export function Result({again, partner, onAgain, onDismiss, duration, discovery, openCard, title, detail, action, finished, waiting, joining, onStart, onHome}: ResultProps) {
  useScreenBack(waiting ? undefined : onHome);
  const seconds = useSecondsLeft(again?.until);
  const active = again && seconds > 0;
  const sent = again?.state === "sent";
  const received = again?.state === "received";
  const note = !again ? detail : again.state === "closed" ? "다시 대화할 수 없어요."
    : !active ? "다시 대화할 시간이 지났어요."
    : sent ? partner + "님의 답을 기다리고 있어요."
    : received ? partner + "님이 한 번 더 대화하고 싶어 해요."
    : "둘 다 원하면 새 채팅방에서 2분 더 이야기해요.";
  return <main className={"page result" + (waiting ? " prolonged" : "") + (active ? " again" : "")}>
    <Masthead />
    <section role="status"><h1>{title}</h1><p>{duration && <>{duration} 동안 함께했어요.<br /></>}{note}</p></section>
    <div>
      {(finished || duration) ? <Farewell /> :
        <Cat variant="portrait" label={waiting ? "대기 중인 고양이와 놀기" : "고양이와 놀기"} />}
      {discovery ? <button className="discovery" onClick={openCard}>
        <b>NEW</b> {discovery} 도감 카드 보기　→
      </button> : active ? null : <p className="pen">{finished ? "다음에 또 봐!" : waiting ? <>몰입 냥이<InlineDots />?</> : "몰입 냥이…?"}</p>}
    </div>
    {active ? <>
      <button className={"primary again-button" + (sent ? " pending" : "")}
        onClick={sent ? onDismiss : onAgain}>
        {sent ? "요청 취소" : received ? "수락하고 2분 더 대화하기" : partner + "님과 한 번 더"}
        <span>{seconds}초</span>
      </button>
      <nav aria-label="다른 선택">
        <button onClick={onStart}>새 상대 찾기</button>
        {received && <button onClick={onDismiss}>거절</button>}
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
