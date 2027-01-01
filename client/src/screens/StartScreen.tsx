import { LunchScreen } from "./LunchScreen";
import { AccountScreen } from "./AccountScreen";
import { AlbumButton, AlbumScreen, type useAlbum } from "./AlbumScreen";
import { Cat, CatArt, CatPair } from "../Cats";
import { useState } from "react";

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
      <button className="account-open" disabled={joining} onClick={() => setScreen("account")}>로그인</button>
      <AlbumButton album={album} disabled={joining} open={() => setScreen("album")} />
    </header>
    <div className="logo"><h1>몰입 냥이</h1><p className="pen">저쪽엔 누가 있을까?</p></div>
    <CatPair />
    <div className="home-actions">
      <p className="intro">몰입캠프에서 만나는 1:1 익명 채팅</p>
      <button className="lunch-open" disabled={joining} onClick={() => setScreen("lunch")}>
        <img src="/lunch/chef.svg" alt="" />오늘 점심 뭐 먹지?<span aria-hidden="true">›</span>
      </button>
    </div>
    <button className="primary" onClick={onStart} disabled={joining}>
      {joining ? <>연결 중<InlineDots /></> : "랜덤으로 연결하기　→"}
    </button>
    <small role="status">{notice || "로그인 없이 시작해요. 대화는 서버에 저장돼요."}</small>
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
  return <main className={"page result" + (waiting ? " prolonged" : "")}>
    <Masthead />
    <section role="status"><h1>{title}</h1><p>{duration && <>{duration} 동안 함께했어요.<br /></>}{detail}</p></section>
    <div>
      {finished ? <CatArt className="bye" /> :
        waiting ? <Cat portrait /> : <div className="portrait"><CatArt /></div>}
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
