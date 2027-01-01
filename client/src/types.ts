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

export type MatchInfo = {
  startedAt: number;
  myNickname: string;
  partnerNickname: string;
};

// 이벤트 이름이나 형식을 바꾸려면 세 명이 먼저 합의한다. (CLAUDE.md의 이벤트 명세)
export type ClientToServerEvents = {
  change_topic: (request: { action: "next" | "swap"; revision: number }) => void;
  typing: (active: boolean) => void;
  join_queue: (preference?: { cat: number }) => void;
  leave_queue: () => void;
  send_message: (data: { text: string }) => void;
  leave_room: () => void;
};

export type ServerToClientEvents = {
  topic_changed: (topic: Topic) => void;
  typing: (active: boolean) => void;
  waiting: () => void;
  matched: (data: MatchInfo) => void;
  new_message: (message: Message) => void;
  room_expired: (endedAt: number) => void;
  partner_left: () => void;
};
