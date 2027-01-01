export type Status = "home" | "waiting" | "chatting" | "ended";

export const MAX_MESSAGE_LENGTH = 500;

export type Message = {
  sender: "me" | "partner";
  text: string;
  sentAt: number;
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

export type Topic = { round: number; choice: number; start: number; revision: number };

export type GameType = "balance" | "tictactoe" | "omok";
type Side = "me" | "partner";

// 미니게임의 상태. 서버가 받는 사람 기준으로 만들어 보낸다.
export type BalanceGame = {
  id: number; // 판이나 문제마다 다르다. 요청에 그대로 넣어 보낸다.
  type: "balance";
  options: [string, string];
  round: number;
  matches: number; // 서로 같은 것을 고른 횟수
  myPick: number | null;
  partnerPicked: boolean;
  partnerPick: number | null; // 둘 다 고르기 전에는 null
  finished: boolean;
};

export type BoardGame = {
  id: number;
  type: "tictactoe" | "omok";
  size: number;
  board: (Side | null)[];
  first: Side; // 먼저 두는 사람
  myTurn: boolean;
  last: number | null; // 마지막에 둔 칸
  line: number[]; // 이긴 줄
  winner: Side | null; // 끝났는데 null이면 무승부
  finished: boolean;
};

export type GameState = BalanceGame | BoardGame;

export type ChatTimer = { deadline: number; pausedAt: number | null };

export type MatchInfo = {
  startedAt: number;
  myNickname: string;
  partnerNickname: string;
};

// 이벤트 이름이나 형식을 바꾸려면 세 명이 먼저 합의한다. (CLAUDE.md의 이벤트 명세)
export type ClientToServerEvents = {
  start_game: (request: { type: GameType }) => void;
  game_move: (request: { id: number; value: number }) => void;
  next_game: (request: { id: number }) => void;
  close_game: (request: { id: number }) => void;
  change_topic: (request: { action: "next" | "swap"; revision: number }) => void;
  typing: (active: boolean) => void;
  join_queue: (preference?: { cat: number }) => void;
  leave_queue: () => void;
  send_message: (data: { text: string }) => void;
  leave_room: () => void;
};

export type ServerToClientEvents = {
  game_state: (game: GameState | null) => void;
  topic_changed: (topic: Topic) => void;
  typing: (active: boolean) => void;
  waiting: () => void;
  matched: (data: MatchInfo) => void;
  new_message: (message: Message) => void;
  room_expired: (endedAt: number) => void;
  partner_left: () => void;
};
