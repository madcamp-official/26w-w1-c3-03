import { useContext } from "react";
import { SoloDesktop, DesktopGuess } from "./SoloPC";
import { useEffect, useState } from "react";
import catalog from "../../../server/catalog.json";
import rules from "../../../server/games/rules.json";
import { colorMarks, toJamo } from "../../../server/games/jamo.mjs";
import { requestJson } from "../request";
import type { Guess, GuessKind } from "../types";
import { Answer, BaseballRules, Records, useGuess } from "./GuessGame";
import { Countdown } from "./Countdown";
import { useSecondsLeft } from "./useSecondsLeft";
import type { RankProps } from "./RankingScreen";
import { SoloResult } from "./SoloResult";
import { formatTime, reportPlay, saveRecord, useRankingAtEnd } from "./soloRecords";
import { drawDigits, judgeDigits } from "./waitingGames";

// 단어 목록은 화면에 넣지 않으므로 판마다 서버에서 하나씩 받는다.
async function requestWord(): Promise<string> {
  const { ok, data } = await requestJson("/api/auth/word", "account");
  if (!ok) throw new Error("Request failed");
  return data.word;
}

type Round = { answer: string; startedAt: number };

// rank가 있으면 3초를 센 뒤 걸린 시간을 재고 최고 기록과 랭킹을 남긴다. 대기 화면에서는 바로 시작하고 시간을 재지 않는다.
export function SoloGuess({ kind, rank }: { kind: GuessKind; rank?: RankProps }) {
  const timed = !!rank;
  const word = kind === "word";
  const startRound = (answer: string): Round => ({ answer, startedAt: Date.now() + (timed ? catalog.prepareSeconds * 1000 : 0) });
  const drawBaseball = () => startRound(drawDigits(rules.baseball.length));
  const [round, setRound] = useState(() => word ? undefined : drawBaseball());
  const [failed, fail] = useState(false);
  const [guesses, setGuesses] = useState<Guess[]>([]);
  const [finished, finish] = useState<{ scores?: number[]; fresh?: boolean }>();
  const scores = finished?.scores; // 걸린 시간(ms) 하나. 정답을 봤으면 없다.
  const solved = !!scores;
  useRankingAtEnd(timed && solved, () => rank!.onRank(scores!, scores![0]));

  useEffect(() => {
    if (round || failed) return;
    let active = true;
    requestWord().then(answer => { if (active) setRound(startRound(answer)); }, () => { if (active) fail(true); });
    return () => { active = false; };
  }, [round, failed]);

  // 대기 화면에서 하는 판은 통계에 세지 않는다.
  useEffect(() => { if (timed && round) reportPlay(kind); }, [round]);

  const countdown = useSecondsLeft(timed ? round?.startedAt : undefined);
  const locked = timed && (!round || countdown > 0);
  const guess = useGuess({ kind, guesses, locked, active: !!round && !finished, onSubmit(text) {
    if (!round) return;
    const marks = word ? colorMarks(text, toJamo(round.answer)) : judgeDigits(text, round.answer);
    setGuesses([...guesses, { text, marks }]);
    if (word ? marks.some(mark => mark !== 2) : marks[0] !== rules.baseball.length) return;
    const time = Date.now() - round.startedAt;
    finish({ scores: [time], fresh: timed && saveRecord(kind, time) });
  } });

  function restart() {
    setGuesses([]);
    finish(undefined);
    setRound(word ? undefined : drawBaseball());
  }

  const desktop = useContext(SoloDesktop);
  const result = <SoloResult kind={kind} value={scores?.[0]} fresh={finished?.fresh} again={restart} rank={rank && scores && { ...rank, scores }} />;
  if (failed) return <section className="game-panel guess-game">
    <p role="alert">단어를 불러오지 못했어요.</p>
    <div className="game-actions"><button onClick={() => fail(false)}>다시 시도</button></div>
  </section>;

  if (desktop && timed) return <DesktopGuess kind={kind} guesses={guesses} guess={guess} busy={locked} countdown={countdown}
    clock={!finished && round && <Stopwatch since={round.startedAt} />} reveal={() => finish({})}>
    {finished && <div className="pc-answer">
      <h2>{solved ? guesses.length + "번 만에 맞혔다냥!" : "다음엔 맞혀 보자냥!"}</h2>
      <Answer text={round!.answer} />
      {result}
    </div>}
  </DesktopGuess>;

  return <section className={"game-panel guess-game " + kind}>
    <div className="game-title">{timed && !finished && <p className="pen" role="timer">{round ? <Stopwatch since={round.startedAt} /> : "준비 중"}</p>}
      <h2 role="status">{solved ? guesses.length + "번 만에 맞혔다냥!" : finished ? "다음엔 맞혀 보자냥!"
        : countdown ? "곧 시작해요!" : word ? "단어를 맞혀라냥!" : "숫자 3개를 맞혀라냥!"}</h2></div>
    <Countdown seconds={countdown}>시작하면 <b>시간을</b> 재요</Countdown>
    {finished ? <Answer text={round!.answer} /> : <>
      <p role="status">{guess.warning ?? guess.copy.hint}</p>
      {!word && <BaseballRules />}
    </>}
    <Records kind={kind} guesses={guesses} title="내 기록" empty={guess.copy.empty} />
    {!finished ? <>
      {guess.pad}
      <div className="game-actions">
        {timed && <button disabled={locked} onClick={() => finish({})}>정답 보기</button>}
        <button disabled={!guess.ready} onClick={guess.submit}>{guess.copy.submit}</button>
      </div>
    </> : timed ? result
      : <div className="game-actions"><button onClick={restart}>한 판 더</button></div>}
  </section>;
}

function Stopwatch({ since }: { since: number }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 100);
    return () => clearInterval(timer);
  }, []);
  return formatTime(Math.max(0, now - since));
}
