import { requestJson } from "../request";
import { useScreenBack } from "../useScreenBack";
import { go } from "../motion";
import { useState, type FormEvent } from "react";
import { Cat } from "../Cats";
import "./account.css";

export function AccountScreen({ home, onLogin, closet = false }: {
  home: () => void; onLogin: () => Promise<void>; closet?: boolean;
}) {
  const [signup, setSignup] = useState(false);
  const [visible, setVisible] = useState(false);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  function back() {
    if (pending) return;
    if (!signup) return home();
    go("back", () => showForm(false));
  }
  function showForm(signup: boolean, message = "") {
    setSignup(signup);
    setVisible(false);
    setNotice(message);
  }
  useScreenBack(back);
  const title = signup ? "회원가입" : "로그인";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const password = form.querySelector<HTMLInputElement>("#password")!;
    const confirm = form.querySelector<HTMLInputElement>("#confirm");
    if (confirm && confirm.value !== password.value) {
      setNotice("비밀번호가 일치하지 않아요.");
      confirm.focus();
      return;
    }
    const username = new FormData(form).get("username");
    setPending(true);
    try {
      const { ok, data } = await requestJson("/api/auth/" + (signup ? "signup" : "login"), "account", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password: password.value }),
      });
      if (!ok) return setNotice(data.error);
      if (!signup) {
        await onLogin();
        if (!closet) home();
        else setNotice("로그인 상태를 확인해 주세요.");
        return;
      }
      go("back", () => showForm(false, "가입이 완료됐어요. 로그인해 주세요."));
    } catch {
      setNotice("서버 연결을 확인하고 다시 시도해 주세요.");
    } finally {
      setPending(false);
    }
  }

  return <main className="page account">
    <header className="mast"><button onClick={back}>‹　{signup ? "로그인" : closet ? "돌아가기" : "홈으로"}</button><b>{closet ? "냥이 옷장" : "flow cat"}</b></header>
    <form id="account-form" key={title} onSubmit={submit} onInput={() => setNotice("")} autoComplete="off">
      <div className="account-hero">
        <div><p className="pen">{signup ? "처음 왔냥?" : "다시 왔냥?"}</p><h1>{title}</h1></div>
        <Cat variant="account-cat" expression={signup ? 2 : 3} />
      </div>
      <label htmlFor="username">아이디</label>
      <input id="username" name="username" type="text" autoComplete="username" autoCapitalize="none"
        spellCheck={false} required pattern="[A-Za-z0-9_]{4,20}" maxLength={20} readOnly={pending}
        title="영문, 숫자, 밑줄(_) 4~20자" placeholder="아이디 예시: flowcat_01" />
      <label htmlFor="password">비밀번호</label>
      <div className="password-field">
        <input id="password" autoComplete={signup ? "new-password" : "current-password"} type={visible ? "text" : "password"} required
          minLength={8} maxLength={signup ? 20 : 128} readOnly={pending} placeholder={signup ? "8~20자로 입력해 주세요" : "비밀번호를 입력해 주세요"} />
        <button type="button" aria-pressed={visible} onClick={() => setVisible(!visible)}>
          {visible ? "숨기기" : "보기"}
        </button>
      </div>
      {signup && <>
        <label htmlFor="confirm">비밀번호 확인</label>
        <input id="confirm" minLength={8} maxLength={20} autoComplete="new-password" readOnly={pending} type={visible ? "text" : "password"} required placeholder="한 번 더 입력해 주세요" />
      </>}
      <p role="status" className={signup && notice ? "account-notice" : ""}>
        {notice || (signup ? "아이디는 영문, 숫자, 밑줄(_) 4~20자로 입력해 주세요." : closet ? "로그인하면 업적으로 얻은 소품을 입힐 수 있어요." : "아이디는 대소문자를 구분하지 않아요.")}
      </p>
    </form>
    <button className="primary" disabled={pending} type="submit" form="account-form">{pending ? "처리 중…" : title}</button>
    <button className="account-switch" disabled={pending} onClick={() => go(signup ? "back" : "forward", () => showForm(!signup))}>
      {signup ? "이미 계정이 있나요?" : "처음 오셨나요?"} <u>{signup ? "로그인" : "회원가입"}</u>
    </button>
  </main>;
}
