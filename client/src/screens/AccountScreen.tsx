import { useScreenBack } from "../useScreenBack";
import { useState, type FormEvent } from "react";
import { CatArt } from "../Cats";
import "./account.css";

export function AccountScreen({ home }: { home: () => void }) {
  const [signup, setSignup] = useState(false);
  const [visible, setVisible] = useState(false);
  const [notice, setNotice] = useState("");
  function back() {
    if (!signup) return home();
    setSignup(false);
    setVisible(false);
    setNotice("");
  }
  useScreenBack(back);
  const title = signup ? "회원가입" : "로그인";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const password = form.querySelector<HTMLInputElement>("#password")!;
    const confirm = form.querySelector<HTMLInputElement>("#confirm");
    if (confirm && confirm.value !== password.value) {
      setNotice("비밀번호가 일치하지 않아요.");
      confirm.focus();
      return;
    }
    setNotice(signup ? "입력을 확인했어요. 실제 회원가입은 아직 지원하지 않아요."
      : "입력 형식을 확인했어요. 홈에서 바로 채팅할 수 있어요.");
    form.reset();
    setVisible(false);
  }

  return <main className="page account">
    <header className="mast"><button onClick={back}>‹　{signup ? "로그인" : "홈으로"}</button><b>flow cat</b></header>
    <form id="account-form" key={title} onSubmit={submit} onInput={() => setNotice("")} autoComplete="off">
      <div className="account-hero">
        <div><p className="pen">{signup ? "처음 왔냥?" : "다시 왔냥?"}</p><h1>{title}</h1></div>
        <div className="account-cat"><CatArt expression={signup ? 2 : 3} /></div>
      </div>
      <label htmlFor="email">이메일</label>
      <input id="email" type="email" autoCapitalize="none" required placeholder="name@example.com" />
      <label htmlFor="password">비밀번호</label>
      <div className="password-field">
        <input id="password" autoComplete="off" type={visible ? "text" : "password"} required
          minLength={signup ? 8 : undefined} placeholder={signup ? "8자 이상 입력해 주세요" : "비밀번호를 입력해 주세요"} />
        <button type="button" aria-pressed={visible} onClick={() => setVisible(!visible)}>
          {visible ? "숨기기" : "보기"}
        </button>
      </div>
      {signup && <>
        <label htmlFor="confirm">비밀번호 확인</label>
        <input id="confirm" autoComplete="off" type={visible ? "text" : "password"} required placeholder="한 번 더 입력해 주세요" />
      </>}
      <p role="status" className={signup && notice ? "account-notice" : ""}>
        {notice || "미리보기 화면이에요. 실제 비밀번호는 입력하지 마세요."}
      </p>
    </form>
    <button className="primary" type="submit" form="account-form">{signup ? title : "로그인 미리보기"}</button>
    <button className="account-switch" onClick={() => {
      setSignup(!signup);
      setVisible(false);
      setNotice("");
    }}>
      {signup ? "이미 계정이 있나요?" : "처음 오셨나요?"} <u>{signup ? "로그인" : "회원가입"}</u>
    </button>
  </main>;
}
