import { PieceImage } from "./ClosetArt";
import { TrackAchievement } from "./achievements";
import { pieces, type Piece } from "./closet";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

// Figma의 조합 번호 순서. 눈을 바꿀 때 기존 동공만 주변 털색으로 덮는다.
const coats = [
  ["턱시도와 버터", "#46464C"],
  ["치즈와 크림", "#FFBE59"],
  ["고등어와 삼색이", "#B7C3CA"],
  ["모카와 소금", "#B9977D"],
  ["살구와 보리", "#FFD3B2"],
  ["얼룩이와 먹물", "#373740", "#FFFDF6"],
  ["눈송이와 서리", "#FFFEFA"],
  ["단풍과 밤톨", "#FFFAEC"],
  ["호두와 연유", "#AA8A78"],
  ["밀크티와 후추", "#F4D69E"],
  ["구름과 비", "#FFFEF8"],
  ["토피와 쿠키", "#C68958"],
];

export function randomPair(previous = -1) {
  if (previous < 0) return Math.floor(Math.random() * coats.length);
  return (previous + 1 + Math.floor(Math.random() * (coats.length - 1))) % coats.length;
}

const Cats = createContext(0);

const Caller = createContext(0);

const Outfits = createContext<{ outfit?: Piece[]; partner?: Piece[] }>({});
export function CatProvider({ pair, caller = pair, outfit, partner, children }: {
  pair: number; caller?: number; outfit?: Piece[]; partner?: Piece[]; children: ReactNode;
}) {
  return <Cats.Provider value={pair}><Caller.Provider value={caller}>
    <Outfits.Provider value={{ outfit, partner }}>{children}</Outfits.Provider>
  </Caller.Provider></Cats.Provider>;
}

function Accessories({ other = false }: { other?: boolean }) {
  const { outfit, partner } = useContext(Outfits);
  const worn = other ? partner : outfit;
  if (!worn?.length) return null;
  return <span className="cat-outfit">
    {worn.map(id => Object.hasOwn(pieces, id) &&
      <PieceImage key={id} name={id} piece={id} className={"cat-piece s" + pieces[id].slot + (other ? " other" : "")} />)}
  </span>;
}

export function CatArt({ className = "", describe = false, expression }: { className?: string; describe?: boolean; expression?: number }) {
  const pair = useContext(Caller);
  const receiver = useContext(Cats);
  const [loadedPair, setLoadedPair] = useState<number>();
  const [loadedReceiver, setLoadedReceiver] = useState<number>();
  const eyes = expression ?? 0;
  const [, left, right = left] = coats[pair];
  const name = receiver === pair ? coats[pair][0] : "두 고양이";
  return <span className={"cat-art " + className} data-pair={pair + 1}>
    {receiver !== pair && <img draggable={false} key={"other-" + receiver} className="coat other-coat"
      onLoad={() => setLoadedReceiver(receiver)} src={`/cats/sets/pair-${receiver + 1}.svg`} alt="" />}
    <img draggable={false} key={pair} className="coat" onLoad={() => setLoadedPair(pair)} src={`/cats/sets/pair-${pair + 1}.svg`} alt={describe ? "실전화로 이야기하는 " + name : ""} />
    {loadedPair === pair && <span className={eyes === 0 ? "auto-eyes" : undefined}>
      <span className="pupil left" style={{ background: left }} />
      <span className="pupil right" style={{ background: right }} />
    </span>}
    {loadedPair === pair && eyes !== 0 && <span className="eyes">
      <img draggable={false} className={"expression eye-" + eyes} src={`/cats/sets/eyes-${eyes}.svg`} alt="" />
      {pair === 5 && <img draggable={false} className={"expression second eye-" + eyes} src={`/cats/sets/eyes-${eyes}.svg`} alt="" />}
    </span>}
    {loadedPair === pair && <Accessories />}
    {(receiver === pair ? loadedPair : loadedReceiver) === receiver && <Accessories other />}
  </span>;
}

function bounce(button: HTMLButtonElement) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  button.animate([
    { transform: "translateY(0)" },
    { transform: "translateY(-3%) scale(.98)", offset: .35 },
    { transform: "translateY(0)" },
  ], { duration: 340, easing: "ease-out" });
}

const leftReactions = [
  { icon: "spark", eyes: 3 }, { icon: "surprise", eyes: 6 },
  { icon: "sleep", eyes: 5 }, { icon: "flower", eyes: 2 },
] as const;
const rightReactions = ["heart", "notes", "fish", "question"] as const;

function useCatReaction<T>(choices: readonly T[], duration = 900, greet = false) {
  const track = useContext(TrackAchievement);
  const previous = useRef(greet ? 0 : -1);
  const [reaction, setReaction] = useState<T | null>(greet ? choices[0] : null);
  useEffect(() => {
    if (reaction === null) return;
    const timer = window.setTimeout(() => setReaction(null), duration);
    return () => window.clearTimeout(timer);
  }, [reaction, duration]);

  function play() {
    track("clicks");
    const last = previous.current;
    const draw = Math.floor(Math.random() * (choices.length - (last < 0 ? 0 : 1)));
    const index = last >= 0 && draw >= last ? draw + 1 : draw;
    previous.current = index;
    setReaction(choices[index]);
  }
  return [reaction, play] as const;
}

const doodles = {
  spark: <>
    <path d="M17 2 Q18 18 32 19 Q19 21 16 37 Q14 22 2 20 Q15 17 17 2Z" fill="#ffbc50" />
    <path d="M33 2 L35 7 39 8 35 10 33 16 31 10 26 8 31 6Z" fill="#28231e" />
  </>,
  surprise: <path d="M9 6 L17 4 18 24 14 25Z M16 31 a3 3 0 1 0 6 -1 a3 3 0 1 0 -6 1 M25 6 L33 8 27 24 23 23Z" fill="#ff825c" />,
  sleep: <path d="M3 22 L17 20 6 35 21 33 M22 7 L35 5 24 17 37 15" strokeWidth="3.5" />,
  flower: <>
    <path d="M13 13 C9 -1 29 -1 27 13 C41 6 43 27 29 25 C37 40 17 42 19 29 C9 42 -1 25 11 23 C-4 20 4 6 13 13Z" fill="#ffa5b4" />
    <circle cx="20" cy="20" r="5" fill="#ffcf57" />
  </>,
  heart: <path d="M20 35 C16 32 1 21 4 11 Q9 0 20 12 C31 -3 44 12 33 23 Q28 30 20 35Z" fill="#ff806c" />,
  notes: <g fill="#7ab9ee">
    <path d="M13 29 L13 9 33 4 33 24 M13 15 L33 10 33 4 13 9Z" />
    <ellipse cx="8" cy="30" rx="6" ry="5" /><ellipse cx="28" cy="25" rx="6" ry="5" />
  </g>,
  fish: <>
    <path d="M2 20 Q13 4 28 17 L37 11 36 29 28 23 Q13 36 2 20Z" fill="#85d7cc" />
    <path d="M10 19h1 M17 14Q22 20 17 26" />
  </>,
  question: <path d="M11 12 C11 1 33 2 28 14 Q27 17 21 20 L20 24 M20 32v1" strokeWidth="5" />,
};

function Doodle({ icon, side }: { icon: keyof typeof doodles; side: "left" | "right" | "solo" }) {
  return <svg className={`doodle ${side} ${icon}`} viewBox="0 0 40 40" aria-hidden="true"
    fill="none" stroke="#28231e" strokeWidth="2.3" strokeLinejoin="round" strokeLinecap="round">
    {doodles[icon]}
  </svg>;
}

export function CatPair({ className = "", onPlay, children }: {
  className?: string;
  onPlay?: () => void;
  children?: (eyes?: number) => ReactNode;
}) {
  const pair = useContext(Cats);
  const [left, greet] = useCatReaction(leftReactions);
  const [right, listen] = useCatReaction(rightReactions);

  return <div className={"pair " + className}>
    {children ? children(left?.eyes) : <CatArt expression={left?.eyes} describe />}
    {left && <Doodle key={left.icon} icon={left.icon} side="left" />}
    {right && <span key={right} aria-hidden="true">
      {!children && <img draggable={false} className={`cat-ears ${right}`} src={`/cats/sets/pair-${pair + 1}.svg`} alt="" />}
      <Doodle icon={right} side="right" />
    </span>}
    <button type="button" aria-label="왼쪽 고양이와 놀기 · 나" onClick={() => { greet(); onPlay?.(); }} />
    <button type="button" aria-label="오른쪽 고양이와 놀기 · 상대방" onClick={() => { listen(); onPlay?.(); }} />
  </div>;
}

const soloReactions = [
  ...leftReactions,
  { icon: "heart", eyes: 11 }, { icon: "notes", eyes: 1 },
  { icon: "fish", eyes: 10 }, { icon: "question", eyes: 7 },
] as const;

// 실전화 그림의 왼쪽은 나, 오른쪽은 상대방이다.
export function ReceiverArt({ reaction }: { reaction?: keyof typeof doodles }) {
  const pair = useContext(Cats);
  const [loadedPair, setLoadedPair] = useState<number>();
  const src = `/cats/sets/pair-${pair + 1}.svg`;
  return <span className="cat-art receiver" data-pair={pair + 1}>
    <img draggable={false} key={pair} className="coat" src={src} onLoad={() => setLoadedPair(pair)} alt="" />
    {reaction && <img draggable={false} key={reaction} className={`cat-ears ${reaction}`} src={src} alt="" />}
    {loadedPair === pair && <Accessories other />}
  </span>;
}

const lines = {
  chef: {
    spark: "뭐 먹을까냥?", surprise: "배고프다냥!", sleep: "밥 먹고 낮잠!",
    flower: "맛있게 먹어!", heart: "한 입만 줘!", notes: "맛있는 시간!",
    fish: "생선 어때?", question: "같이 먹을래?",
  },
  friend: {
    spark: "또 만났냥!", surprise: "깜짝이야!", sleep: "졸리다냥…",
    flower: "반갑다냥!", heart: "좋아해냥!", notes: "골골골~",
    fish: "간식 줄래?", question: "더 놀아 줄래?",
  },
  hidden: {
    spark: "날 찾아봐!", surprise: "들켰다냥!", sleep: "자는 척…",
    flower: "곧 만나자!", heart: "기다릴게!", notes: "숨바꼭질!",
    fish: "간식 냄새다!", question: "누구게?",
  },
};

type CatProps = {
  variant?: "caller" | "portrait" | "avatar" | "album-portrait" | "account-cat" | "chef";
  label?: string;
  expression?: number;
  alert?: boolean;
  greeting?: keyof typeof lines;
};

export function Cat({ variant = "caller", label, alert = false, expression, greeting }: CatProps) {
  const voice = greeting ?? (variant === "chef" ? "chef" : undefined);
  const [reaction, play] = useCatReaction(soloReactions, voice ? 1900 : 900, !!greeting);
  const effect = reaction ?? (alert ? leftReactions[1] : null);
  const receiver = variant === "avatar" || variant === "album-portrait";
  const name = variant === "chef" ? "셰프 냥이" : receiver ? "상대방 고양이" : variant === "caller" ? "대기 중인 고양이" : "고양이";
  return <button type="button" className={variant + " playful"}
    aria-label={label ?? name + "와 놀기"}
    onClick={event => {
      bounce(event.currentTarget);
      play();
    }}>
    {variant === "chef" ? <img draggable={false} className="food-art" src="/lunch/chef.svg" alt="" /> :
      <span className="cat-crop">
        {receiver ? <ReceiverArt reaction={effect?.icon} /> : <CatArt expression={effect?.eyes ?? expression} />}
      </span>}
    {effect && <Doodle key={effect.icon} icon={effect.icon} side="solo" />}
    {voice && <span className="cat-speech" role="status">
      {reaction && <span key={reaction.icon}>{lines[voice][reaction.icon]}</span>}
    </span>}
  </button>;
}
