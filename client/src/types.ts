export type Status = "home" | "waiting" | "chatting" | "ended";

export const MAX_MESSAGE_LENGTH = 500;

export type Message = {
  sender: "me" | "partner";
  text: string;
  sentAt: number;
  reaction?: true; // 빠른 반응. 화면에서만 쓰고 서버는 보내지 않는다.
};

export type ChatScreenProps = {
  messages: Message[];
  myNickname: string;
  partnerNickname: string;
  partnerLeft: boolean; // status === "ended"
  onSend: (text: string) => void;
  onLeave: () => void;
  onRematch: () => void;
  onHome: () => void;
};

// index는 server/catalog.json의 reactions 순서다.
export type Reaction = { sender: "me" | "partner"; index: number };

export type Topic = { revision: number; topicIndex?: number };

export type Again = {
  id: string;
  state: "available" | "sent" | "received" | "expired" | "closed";
  remainingMs?: number;
};

export type MatchInfo = {
  againId?: string;
  partnerTitle?: string;
  partnerOutfit?: import("./closet").Piece[];
  games?: NewGameKind[]; // 두 화면이 모두 지원하는 새 게임. 없으면 기존 게임만 할 수 있다.
  startedAt: number;
  topicOffset?: number;
  myNickname: string;
  partnerNickname: string;
};

// 이벤트 이름이나 형식을 바꾸려면 세 명이 먼저 합의한다. (CLAUDE.md의 이벤트 명세)
export type BoardKind = "tic" | "gomoku";
// 배포 전에 열어 둔 화면이 모르는 게임. 서버에 지원 목록으로 보낸다.
export const newGames = ["baseball", "word", "profile", "darts", "yacht"] as const;
export type NewGameKind = typeof newGames[number];
export type GameKind = BoardKind | "balance" | "wheel" | NewGameKind;
export type GameAction = { action: "invite"; kind: GameKind; turnSeconds?: number } // turnSeconds는 오목만 쓴다.
  | { action: "move" | "pick"; at: number }
  | { action: "submitMenus"; items: string[] }
  | { action: "guess"; text: string }
  | { action: "answers"; answers: Record<ProfileItem, string> }
  | { action: "throw"; vx: number; vy: number }
  | { action: "roll"; keep: boolean[] }
  | { action: "score"; category: number }
  | { action: "spin" | "editMenus" }
  | { action: "accept" | "cancel" | "resign" };
export type SharedWheelGame = {
  turnRemainingMs?: number; turnEndsAt?: number;
  phase: "play" | "over"; kind: "wheel"; items: string[]; index?: number; mineReady: boolean; partnerReady: boolean;
};
export type GameResult = { game: Game; index: number; kind: GameKind; label: string; session: number };
export type Game = { revision: number } & (
  { phase: "idle"; reason?: "cancel" | "decline" | "wheelTimeout" } |
  { mine: 1 | 2 } & (
    { phase: "invite"; kind: GameKind; turnSeconds?: number; invitePaused?: boolean; pauseLeftMs?: number; resumeAt?: number } |
    { phase: "play" | "over"; kind: BoardKind; board: number[]; forbidden?: Record<number, "33" | "44" | "장목">; turn: number; last?: number;
      turnSeconds?: number; turnRemainingMs?: number; turnEndsAt?: number;
      winner?: number; line?: number[]; reason?: "resign" | "timeout" } |
    SharedWheelGame | BalanceGame | GuessGame | ProfileGame | DartsGame | YachtGame
  )
);
// 숫자야구의 marks는 [스트라이크, 볼], 단어 맞추기는 칸마다 2(초록), 1(노랑), 0(회색)이다.
export type GuessKind = "baseball" | "word";
export type Guess = { text: string; marks: number[] };
// 정답과 상대의 기록은 끝난 뒤에만 온다. match는 한 판 동안 바뀌지 않는다.
export type GuessGame = {
  phase: "play" | "over"; kind: GuessKind; match: number;
  guesses: Guess[]; partnerCount: number;
  turnRemainingMs?: number; turnEndsAt?: number;
  answer?: string; partnerGuesses?: Guess[];
  winner?: number; reason?: "resign" | "timeout";
};
// 상대 맞추기. 상대가 입력한 정답은 끝난 뒤에도 오지 않는다. item과 turn은 퀴즈 중에만 온다.
export type ProfileItem = "gender" | "class" | "mbti" | "name";
export type ProfileGame = {
  phase: "play" | "over"; kind: "profile"; match: number;
  stage: "setup" | "quiz"; ready?: boolean; partnerReady?: boolean;
  item?: ProfileItem; turn?: number;
  // player는 답한 사람, text가 null이면 시간 안에 답하지 못한 것이다.
  results: { player: 1 | 2; item: ProfileItem; text: string | null; correct: boolean }[];
  turnRemainingMs?: number; turnEndsAt?: number;
  winner?: number; reason?: "resign";
};
// 다트. 판의 가운데가 (0, 0), 반지름이 1이고 위쪽과 오른쪽이 양수다.
export type DartsGame = {
  phase: "play" | "over"; kind: "darts"; match: number; turn?: number;
  throws: { player: 1 | 2; x: number; y: number; score: number }[];
  turnRemainingMs?: number; turnEndsAt?: number;
  winner?: number; reason?: "resign" | "timeout";
};
// 요트 다이스. scores는 [초대한 사람, 초대받은 사람]이고 족보 순서는 server/games/yachtRules.mjs와 같다.
export type YachtGame = {
  phase: "play" | "over"; kind: "yacht"; match: number; turn?: number;
  dice: number[]; kept: boolean[]; rolls: number; scores: YachtScores[];
  last?: { player: 1 | 2; category: number; points: number; dice: number[] };
  turnRemainingMs?: number; turnEndsAt?: number;
  winner?: number; reason?: "resign" | "timeout";
};
export type YachtScores = (number | null)[];
// partnerPick은 둘 다 고르기 전까지 null이다.
export type BalanceGame = {
  phase: "play" | "over"; kind: "balance"; options: [string, string];
  timedOut?: boolean; turnRemainingMs?: number; turnEndsAt?: number;
  advanceInMs?: number; advanceAt?: number;
  review?: { options: string[]; myPick: number | null; partnerPick: number | null }[];
  round: number; rounds: number; answered: number; matches: number;
  myPick: number | null; partnerPicked: boolean; partnerPick: number | null;
};

export type ClientToServerEvents = {
  set_outfit: (items: import("./closet").Piece[]) => void;
  set_title: (id: string | null) => void;
  game_action: (request: GameAction & { revision: number }) => void;
  reaction: (index: number) => void;
  change_topic: (request: { revision: number }) => void;
  typing: (active: boolean) => void;
  chat_again: (request: { id: string; accept: boolean }) => void;
  join_queue: (preference?: { canRepeat?: boolean; cat: number; outfit?: string[]; title?: string; sessionId?: string; games?: readonly NewGameKind[] }) => void;
  leave_queue: () => void;
  send_message: (data: { text: string }) => void;
  leave_room: () => void;
};

export type ServerToClientEvents = {
  chat_again: (offer: Again) => void;
  partner_outfit: (items: import("./closet").Piece[]) => void;
  partner_title: (title: string | null) => void;
  game_state: (game: Game, remainingMs: number) => void;
  reaction: (reaction: Reaction) => void;
  topic_changed: (topic: Topic) => void;
  typing: (active: boolean) => void;
  waiting: () => void;
  matched: (data: MatchInfo) => void;
  new_message: (message: Message) => void;
  room_expired: (endedAt: number) => void;
  partner_left: () => void;
};
