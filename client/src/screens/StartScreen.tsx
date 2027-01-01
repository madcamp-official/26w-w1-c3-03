import { useScreenBack } from "../useScreenBack";
import { LunchScreen } from "./LunchScreen";
import { AccountScreen } from "./AccountScreen";
import { AlbumButton, AlbumScreen, type useAlbum } from "./AlbumScreen";
import { Cat, CatArt, CatPair } from "../Cats";
import { useEffect, useRef, useState } from "react";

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
  const [screen, setScreen] = useState<"home" | "album" | "account" | "lunch">("home");
  const [dismissed, setDismissed] = useState(false);
  const [username, setUsername] = useState<string | null>(null);
  const [isAdmin, setAdmin] = useState(false);
  const logoutDialog = useRef<HTMLDialogElement>(null);
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [accountError, setAccountError] = useState("");
  useEffect(() => {
    if (screen !== "home") return;
    const controller = new AbortController();
    fetch("/api/auth/me", { signal: controller.signal })
      .then(response => response.json())
      .then(data => {
        setUsername(data.username ?? null);
        setAdmin(data.isAdmin === true);
        setAccountError(data.error ?? "");
      })
      .catch(() => {
        if (!controller.signal.aborted) setAccountError("로그인 상태를 확인할 수 없어요.");
      });
    return () => controller.abort();
  }, [screen]);
  function openAccount() {
    if (!username) return setScreen("account");
    logoutDialog.current?.showModal();
    setConfirmingLogout(true);
  }
  function cancelLogout() {
    if (!loggingOut) logoutDialog.current?.close();
  }
  async function logout() {
    if (loggingOut || !username) return;
    setLoggingOut(true);
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST", headers: { "Content-Type": "application/json" },
      });
      if (!response.ok) throw new Error();
      setUsername(null);
      setAdmin(false);
      setAccountError("");
    } catch {
      setAccountError("로그아웃하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setLoggingOut(false);
      logoutDialog.current?.close();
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
      onStart={onStart} onHome={() => setDismissed(true)} joining={joining} />;
  }
  if (screen === "lunch") return <LunchScreen home={() => setScreen("home")} />;
  if (screen === "account") return <AccountScreen home={() => setScreen("home")} />;
  if (screen === "album") return <AlbumScreen album={album} home={() => setScreen("home")}
    start={() => { setScreen("home"); onStart(); }} />;
  return <main className="page home">
    <header className="mast"><b>flow cat</b>
      <button className="account-open" disabled={joining} aria-haspopup={username ? "dialog" : undefined} onClick={openAccount}>{username ? "로그아웃" : "로그인"}</button>
      <AlbumButton album={album} disabled={joining} open={() => setScreen("album")} />
    </header>
    <div className="logo"><h1>몰입 냥이</h1><p className="pen">{showHint ? "나를 눌러 봐! ↘" : "저쪽엔 누가 있을까?"}</p></div>
    <CatPair onPlay={played} />
    <div className="home-actions">
      <p className="intro">몰입캠프에서 만나는 2분 익명 채팅</p>
      <button className="lunch-open" disabled={joining} onClick={() => setScreen("lunch")}>
        <img draggable={false} src="/lunch/chef.svg" alt="" />오늘 뭐 먹지? 룰렛<span aria-hidden="true">›</span>
      </button>
    </div>
    <button className="primary" onClick={onStart} disabled={joining}>
      {joining ? <>연결 중<InlineDots /></> : "랜덤으로 연결하기　→"}
    </button>
    <small role="status">{notice || accountError || (isAdmin
      ? <a style={{ color: "inherit", fontWeight: 700 }} href="/api/auth/admin">{username}님 · 관리자 페이지 →</a>
      : username ? `${username}님 · 대화는 서버에 저장돼요.` : "로그인 없이 시작해요. 대화는 서버에 저장돼요.")}</small>
    <dialog ref={logoutDialog} aria-labelledby="logout-title" aria-describedby="logout-description"
      onCancel={event => { if (loggingOut) event.preventDefault(); }}
      onClose={() => setConfirmingLogout(false)}>
      <h2 id="logout-title">로그아웃할까요?</h2>
      <p id="logout-description">{username}님 계정에서 로그아웃해요.<br />익명 채팅은 계속 이용할 수 있어요.</p>
      <button className="primary" disabled={loggingOut} onClick={cancelLogout}>취소</button>
      <button className="plain" disabled={loggingOut} onClick={logout}>{loggingOut ? "처리 중…" : "로그아웃"}</button>
    </dialog>
  </main>;
}

type ResultProps = {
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

export function Result({duration, discovery, openCard, title, detail, action, finished, waiting, joining, onStart, onHome}: ResultProps) {
  useScreenBack(waiting ? undefined : onHome);
  return <main className={"page result" + (waiting ? " prolonged" : "")}>
    <Masthead />
    <section role="status"><h1>{title}</h1><p>{duration && <>{duration} 동안 함께했어요.<br /></>}{detail}</p></section>
    <div>
      {(finished || duration) ? <Farewell /> :
        <Cat variant="portrait" label={waiting ? "대기 중인 고양이와 놀기" : "고양이와 놀기"} />}
      {discovery ? <button className="discovery" onClick={openCard}>
        <b>NEW</b> {discovery} 도감 카드 보기　→
      </button> : <p className="pen">{finished ? "다음에 또 봐!" : waiting ? <>몰입 냥이<InlineDots />?</> : "몰입 냥이…?"}</p>}
    </div>
    <button className="primary" disabled={joining} onClick={onStart}>
      {joining ? <>연결 중<InlineDots /></> : action ?? "새 상대 찾기"}
    </button>
    <button className="plain" onClick={onHome}>홈으로</button>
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
