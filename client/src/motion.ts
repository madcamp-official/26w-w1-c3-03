import type { SyntheticEvent } from "react";
import { flushSync } from "react-dom";

// forward: 새 화면이 오른쪽에서 들어온다. back: 이전 화면으로 돌아간다.
// panel: 채팅 안에서 게임판을 열고 닫는다. expand: 게임판을 덮은 대화창을 접는다.
type Nav = "forward" | "back" | "panel" | "expand";

let latest: ViewTransition | undefined;
let updating = false;

// 사용자가 누른 화면 이동을 motion.css의 전환으로 잇는다.
// update는 이전 화면을 찍은 뒤(보통 다음 프레임)에 실행된다.
export function go(nav: Nav, update: () => void) {
  const event = window.event;
  // iOS의 밀어서 뒤로 가기처럼 브라우저가 이미 움직임을 보여 준 경우에는 겹치지 않게 한다.
  const alreadyShown = event instanceof PopStateEvent && event.hasUAVisualTransition;
  if (updating || alreadyShown || !document.startViewTransition ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches) return update();

  const root = document.documentElement;
  root.dataset.nav = nav;
  const transition = document.startViewTransition(() => {
    updating = true;
    try { flushSync(update); } finally { updating = false; }
    // 슬라이드와 화면의 기본 등장 효과가 겹치지 않게 한다.
    for (const animation of document.getAnimations()) {
      if (animation instanceof CSSAnimation && animation.animationName === "screen-in") animation.finish();
    }
  });
  latest = transition;
  function finish() {
    if (latest === transition) delete root.dataset.nav;
  }
  // 연속으로 누르거나 키보드가 열리면 전환이 생략된다. 화면은 정상적으로 바뀌므로 오류가 아니다.
  transition.ready.catch(() => {});
  transition.finished.then(finish, finish);
}

// 상대의 수락처럼 누르지 않아도 바뀌는 화면이 뚝 끊기지 않게 한다.
export function fadeIn(screen: HTMLElement | null) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  screen?.animate({ opacity: [0, 1], translate: ["0 14px", "none"] }, { duration: 300, easing: "ease-out" });
}

// 내려가는 움직임이 끝난 뒤에 닫는다. 닫힐 때 내용을 지우는 창도 끝까지 내용이 보인다.
export function closeSheet(dialog: HTMLDialogElement | null) {
  if (!dialog?.open || "closing" in dialog.dataset) return;
  dialog.dataset.closing = "";
  function close() {
    delete dialog!.dataset.closing;
    dialog!.close();
  }
  const animations = dialog.getAnimations();
  if (!animations.length) return close();
  void Promise.allSettled(animations.map(animation => animation.finished)).then(close);
}

export function cancelSheet(event: SyntheticEvent<HTMLDialogElement>) {
  event.preventDefault();
  closeSheet(event.currentTarget);
}
