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
  startedAt: number;
  topicOffset?: number;
  myNickname: string;
  partnerNickname: string;
};

// 이벤트 이름이나 형식을 바꾸려면 세 명이 먼저 합의한다. (CLAUDE.md의 이벤트 명세)
export type BoardKind = "tic" | "gomoku";
export type GameKind = BoardKind | "balance" | "wheel";
export type GameAction = { action: "invite"; kind: GameKind }
  | { action: "move" | "pick"; at: number }
  | { action: "submitMenus"; items: string[] }
  | { action: "spin" | "editMenus" }
  | { action: "accept" | "cancel" | "resign" };
export type SharedWheelGame = {
  phase: "play" | "over"; kind: "wheel"; items: string[]; index?: number; mineReady: boolean; partnerReady: boolean;
};
export type GameResult = { game: Game; index: number; kind: GameKind; label: string; session: number };
export type Game = { revision: number } & (
  { phase: "idle"; reason?: "cancel" | "decline" } |
  { mine: 1 | 2 } & (
    { phase: "invite"; kind: GameKind; invitePaused?: boolean; pauseLeftMs?: number; resumeAt?: number } |
    { phase: "play" | "over"; kind: BoardKind; board: number[]; forbidden?: Record<number, "33" | "44" | "장목">; turn: number; last?: number;
      turnRemainingMs?: number; turnEndsAt?: number;
      winner?: number; line?: number[]; reason?: "resign" | "timeout" } |
    SharedWheelGame | BalanceGame
  )
);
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
  set_title: (id: string | null) => void;
  game_action: (request: GameAction & { revision: number }) => void;
  reaction: (index: number) => void;
  change_topic: (request: { revision: number }) => void;
  typing: (active: boolean) => void;
  chat_again: (request: { id: string; accept: boolean }) => void;
  join_queue: (preference?: { canRepeat?: boolean; cat: number; title?: string; sessionId?: string }) => void;
  leave_queue: () => void;
  send_message: (data: { text: string }) => void;
  leave_room: () => void;
};

export type ServerToClientEvents = {
  chat_again: (offer: Again) => void;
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
