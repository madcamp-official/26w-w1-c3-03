import { useState, type MouseEvent } from "react";
import { CatArt } from "../Cats";
import rules from "../../../server/games/rules.json";
import type { GameAction, ProfileGame as ProfileGameState, ProfileItem } from "../types";

const items: ProfileItem[] = ["gender", "class", "mbti", "name"];
// label 뒤에 붙는 조사까지 함께 둔다.
const labels = {
  gender: { label: "성별", ask: "성별은", object: "성별을" },
  class: { label: "분반", ask: "분반은", object: "분반을" },
  mbti: { label: "MBTI", ask: "MBTI는", object: "MBTI를" },
  name: { label: "이름", ask: "이름은", object: "이름을" },
};
const axes = ["EI", "NS", "FT", "JP"];
const formats = Object.fromEntries(items.map(item => [item, new RegExp(rules.profile[item])])) as Record<ProfileItem, RegExp>;
const blank: Record<ProfileItem, string> = { gender: "", class: "", mbti: "    ", name: "" };

// 아이폰 등에서 자모가 나뉘어 들어와도 같은 이름으로 비교한다.
const clean = (text: string) => text.normalize("NFC").trim();
const show = (item: ProfileItem, text: string) => item === "class" ? text + "분반" : text;

// 입력칸에서 포커스가 먼저 빠지면 키보드에 맞춘 배치가 바뀌어 누르던 버튼이 눌리지 않는다.
// 누르는 동안에는 포커스를 두고, 클릭이 끝난 뒤에 키보드를 닫는다.
const onButton = (event: MouseEvent) => !!(event.target as Element).closest("button");
const steadyTaps = {
  onMouseDown: (event: MouseEvent) => { if (onButton(event)) event.preventDefault(); },
  onClick: (event: MouseEvent) => {
    const field = document.activeElement;
    if (onButton(event) && field instanceof HTMLInputElement) field.blur();
  },
};

function Choice({ letter, picked, disabled, onPick }: { letter: string; picked: boolean; disabled?: boolean; onPick: () => void }) {
  return <button type="button" aria-pressed={picked} disabled={disabled} onClick={onPick}>{letter}</button>;
}

// 내 정답을 입력할 때와 상대의 정답을 맞힐 때 함께 쓴다.
function Field({ item, value, change, disabled }: {
  item: ProfileItem; value: string; change: (value: string) => void; disabled?: boolean;
}) {
  const { label } = labels[item];
  if (item === "gender") return <div className="profile-field" role="group" aria-label={label}>
    {["남", "여"].map(letter => <Choice key={letter} letter={letter} picked={value === letter} disabled={disabled} onPick={() => change(letter)} />)}
  </div>;
  if (item === "mbti") return <div className="profile-field mbti" role="group" aria-label={label}>
    {axes.map((pair, i) => <span key={pair}>{[...pair].map(letter => <Choice key={letter} letter={letter} picked={value[i] === letter}
      disabled={disabled} onPick={() => change(value.slice(0, i) + letter + value.slice(i + 1))} />)}</span>)}
  </div>;
  const number = item === "class";
  return <label className="profile-field">
    <input aria-label={label} value={value} disabled={disabled} autoComplete="off" enterKeyHint="done"
      inputMode={number ? "numeric" : "text"} maxLength={number ? 2 : 10} placeholder={number ? "숫자" : "한글 이름"}
      onChange={event => change(number ? event.target.value.replace(/\D/g, "") : event.target.value)}
      onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur(); }} />
    {number && "분반"}
  </label>;
}

type Props = {
  name: string; game: ProfileGameState & { mine: 1 | 2 }; play: (action: GameAction) => void;
  partnerNickname: string; archived?: boolean; menu: () => void;
};

function Setup({ name, game, play, partnerNickname }: Props) {
  const [answers, setAnswers] = useState(blank);
  const { ready, partnerReady } = game;
  const cleaned = Object.fromEntries(items.map(item => [item, clean(answers[item])])) as typeof blank;
  const complete = items.every(item => formats[item].test(cleaned[item]));
  return <section className="game-panel profile-game setup" {...steadyTaps}>
    <div className="game-title"><p className="pen">{name}</p><h2>내 정답을 적어라냥!</h2></div>
    <p className="profile-consent">상대가 맞히면 내 성별, 분반, MBTI, 이름이 상대에게 알려져요.
      입력한 정답은 저장하지 않지만, 채팅으로 말한 내용은 저장돼요.</p>
    <div className="profile-fields">
      {items.map(item => <div key={item}><b>{labels[item].label}</b>
        <Field item={item} value={answers[item]} disabled={ready}
          change={value => setAnswers(current => ({ ...current, [item]: value }))} /></div>)}
    </div>
    <small role="status">{ready ? partnerNickname + "님이 입력하기를 기다리고 있어요."
      : partnerReady ? partnerNickname + "님은 준비를 마쳤어요." : "이름은 한글 2~10자로 적어 주세요."}</small>
    <div className="game-actions">
      <button onClick={() => play({ action: "resign" })}>그만하기</button>
      <button disabled={ready || !complete} onClick={() => play({ action: "answers", answers: cleaned })}>
        {ready ? "준비 완료" : "동의하고 준비 완료"}</button>
    </div>
  </section>;
}

function Scores({ game, partnerNickname }: Pick<Props, "game" | "partnerNickname">) {
  return <table className="profile-scores">
    <thead><tr><td />{items.map(item => <th key={item} scope="col">{labels[item].label}</th>)}<th scope="col">맞힘</th></tr></thead>
    <tbody>{([game.mine, 3 - game.mine]).map(player => {
      const mine = game.results.filter(result => result.player === player);
      return <tr key={player}><th scope="row">{player === game.mine ? "나" : partnerNickname}</th>
        {items.map(item => {
          const result = mine.find(result => result.item === item);
          return <td key={item} data-correct={result?.correct} aria-label={!result ? "아직" : result.correct ? "정답" : "오답"}>
            {!result ? "·" : result.correct ? "O" : "X"}</td>;
        })}
        <td><b>{mine.filter(result => result.correct).length}</b></td></tr>;
    })}</tbody>
  </table>;
}

function Quiz({ name, game, play, partnerNickname }: Props) {
  const item = game.item!;
  const [answer, setAnswer] = useState(blank[item]);
  const [resigning, resign] = useState(false);
  const myTurn = game.turn === game.mine;
  const text = clean(answer);
  const last = game.results.at(-1);
  const { ask, object } = labels[item];
  return <section className="game-panel profile-game quiz" {...steadyTaps}>
    <p className="pen">{name}　/　{items.indexOf(item) + 1} / {items.length}</p>
    <Scores game={game} partnerNickname={partnerNickname} />
    {last && <p className="profile-last" role="status" data-correct={last.correct}>
      {last.player === game.mine ? "내 답" : partnerNickname + "의 답"} · {last.text === null ? "시간 초과"
        : show(last.item, last.text) + (last.correct ? " 정답!" : " 땡!")}</p>}
    <h2>{myTurn ? partnerNickname + "의 " + ask + "?" : "상대가 내 " + object + " 맞히는 중"}</h2>
    {resigning ? <p>그만하면 이번 판은 패배로 끝나요.</p>
      : myTurn ? <Field item={item} value={answer} change={setAnswer} />
      : <p>채팅으로 물어보면 힌트를 주세요.</p>}
    <button className="guess-resume" onPointerDown={event => event.preventDefault()}
      onClick={event => event.currentTarget.closest("main")?.querySelector("textarea")?.blur()}>
      {myTurn ? "답 고르기" : "게임 계속하기"}</button>
    <div className="game-actions">
      {resigning ? <>
        <button onClick={() => resign(false)}>계속하기</button>
        <button onClick={() => play({ action: "resign" })}>기권하기</button>
      </> : <>
        <button onClick={() => resign(true)}>기권</button>
        <button disabled={!myTurn || !formats[item].test(text)} onClick={() => play({ action: "guess", text })}>
          {myTurn ? "정답!" : "상대 차례"}</button>
      </>}
    </div>
  </section>;
}

export function ProfileGame(props: Props) {
  const { name, game, play, partnerNickname, archived, menu } = props;
  // 차례가 바뀌면 고르던 답을 비운다.
  if (game.phase === "play") return game.stage === "setup" ? <Setup {...props} /> : <Quiz key={game.results.length} {...props} />;
  const won = game.winner === game.mine;
  return <section className="game-panel profile-game over">
    <div className="game-title">
      <span className="result-face"><CatArt expression={won ? 3 : game.winner ? 5 : 2} /></span>
      <p className="pen">{name}　/　결과</p>
      <h2 role="status">{!game.winner ? "비겼다냥!" : won ? "내가 이겼다냥!" : "아쉽게 졌다냥!"}</h2>
    </div>
    <p>{game.reason === "resign" ? (won ? "상대가 기권했어요." : "기권으로 끝났어요.")
      : !game.winner ? "똑같이 맞혔어요." : (won ? "내가" : "상대가") + " 더 많이 맞혔어요!"}</p>
    <Scores game={game} partnerNickname={partnerNickname} />
    {!archived && <div className="game-actions">
      <button onClick={menu}>게임 선택</button>
      <button onClick={() => play({ action: "invite", kind: "profile" })}>한 판 더</button>
    </div>}
  </section>;
}
