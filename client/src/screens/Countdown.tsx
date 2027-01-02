import type { ReactNode } from "react";
import catalog from "../../../server/catalog.json";
import type { GameKind } from "../types";
import { useSecondsLeft } from "./useSecondsLeft";

type Timed = { kind: GameKind; stage?: string; turnSeconds?: number; turnEndsAt?: number };

// 한 차례의 제한 시간(초). 오목은 초대할 때 고른 시간을 따른다.
export function turnLimit({ kind, stage, turnSeconds }: Timed) {
  return turnSeconds ?? catalog.turnSeconds[stage === "setup" ? "profileSetup" : kind];
}

// 시작하기 전에 남은 초. 첫 차례의 마감에는 준비 시간이 더해져 있다.
export function useCountdown(game: Timed | undefined) {
  return useSecondsLeft(game?.turnEndsAt && game.turnEndsAt - turnLimit(game) * 1000);
}

export function Countdown({ seconds, children }: { seconds: number; children: ReactNode }) {
  return seconds > 0 && <div className="start-countdown">
    <span>{children}</span>
    <strong aria-hidden="true" key={seconds}>{seconds}</strong>
  </div>;
}

const paces = ["빠르게", "알맞게", "느긋하게"];

// 오목을 시작하기 전에 한 수의 제한 시간을 고른다.
export function TurnPicker({ pick, children }: { pick: (seconds: number) => void; children?: ReactNode }) {
  return <section className="game-panel lobby turn-picker">
    <div><p className="pen">오목</p><h2>한 수에 몇 초로 할까냥?</h2></div>
    <div className="turn-choices" role="group" aria-label="한 수의 제한 시간">
      {catalog.gomokuSeconds.map((seconds, i) => <button key={seconds} onClick={() => pick(seconds)}>
        <b>{seconds}초</b><span>{paces[i]}</span>
      </button>)}
    </div>
    {children}
  </section>;
}
