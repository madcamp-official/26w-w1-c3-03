import { Cat, CatArt, CatPair } from "../Cats";
import { useState } from "react";

export function Masthead() {
  return <header className="mast"><b>CAT LINE</b>1:1 익명 채팅</header>;
}

type StartScreenProps = {
  joining: boolean;
  notice: string;
  onStart: () => void;
};

export function StartScreen({ joining, notice, onStart }: StartScreenProps) {
  const [dismissed, setDismissed] = useState(false);
  if (notice && !dismissed) {
    return <Result title="연결이 끊겼어요" detail={notice} action="다시 연결하기"
      onStart={onStart} onHome={() => setDismissed(true)} joining={joining} />;
  }
  return <main className="page home">
    <Masthead />
    <div className="logo"><h1>여보냥!</h1><p className="pen">저쪽엔 누가 있을까?</p></div>
    <CatPair />
    <p className="intro">몰입캠프에서 만나는 1:1 익명 채팅</p>
    <button className="primary" onClick={onStart} disabled={joining}>
      {joining ? "연결 중…" : "랜덤으로 연결하기　→"}
    </button>
    <small role="status">{notice || "로그인 없이 시작하고 대화는 저장하지 않아요."}</small>
  </main>;
}

type ResultProps = {
  title: string;
  detail: string;
  action?: string;
  finished?: boolean;
  waiting?: boolean;
  joining?: boolean;
  onStart: () => void;
  onHome: () => void;
};

export function Result({title, detail, action, finished, waiting, joining, onStart, onHome}: ResultProps) {
  return <main className={"page result" + (waiting ? " prolonged" : "")}>
    <Masthead />
    <section role="status"><h1>{title}</h1><p>{detail}</p></section>
    <div>
      {finished ? <CatArt className="bye" /> :
        waiting ? <Cat portrait /> : <div className="portrait"><CatArt /></div>}
      <p className="pen">{finished ? "다음에 또 봐!" : "여보냥…?"}</p>
    </div>
    <button className="primary" disabled={joining} onClick={onStart}>
      {joining ? "연결 중…" : action ?? "새 상대 찾기"}
    </button>
    <button className="plain" onClick={onHome}>홈으로</button>
  </main>;
}
