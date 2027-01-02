// 플레이 횟수를 세는 게임. 대전은 채팅방에서 둘이, 솔로는 홈에서 혼자 하는 게임이다.
// 오늘의 단어와 대기 화면의 게임은 세지 않는다.
export const playedGames = {
  duel: ["tic", "gomoku", "balance", "wheel", "baseball", "word", "profile", "darts", "yacht"],
  solo: ["tic", "gomoku", "baseball", "word", "darts", "yacht"],
};
export const isPlayedGame = (mode, game) => Object.hasOwn(playedGames, mode) && playedGames[mode].includes(game);
