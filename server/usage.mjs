// Only aggregate counters leave the room. Never persist an account-to-room mapping.
export const kinds = ["tic","gomoku","baseball","word","profile","darts","yacht","wheel"];
export function usageFor(sockets) {
  const counters = new Map();
  const bump = (owner, key, n = 1) => {
    if (owner == null) return;
    if (!counters.has(owner)) counters.set(owner, {});
    const values = counters.get(owner);
    values[key] = (values[key] ?? 0) + n;
  };
  const players = sockets.map(s => s.data.account?.toLowerCase());
  let active;
  function game(state) {
    if (active && state.phase !== "play") {
      const result = state.phase === "over";
      const decided = result && [1,2].includes(state.winner);
      const winner = state.winner === state.mine ? 0 : 1;
      const stat = key => active + "_" + key;
      if (decided) {
        bump("",stat("wins"));
        bump("",stat("losses"));
        players.forEach((name,i) => bump(name,stat(i === winner ? "wins" : "losses")));
      } else {
        const key = stat(!result ? "interrupted" : state.winner === 0 ? "draws" : "finished");
        for (const name of ["",...players]) bump(name,key);
      }
      active = undefined;
    }
    if (!active && state.phase === "play" && kinds.includes(state.kind)) {
      active = state.kind;
      for (const name of ["",...players]) bump(name, active + "_plays");
    }
  }
  return {
    game,
    message(id) { bump(players[sockets.findIndex(s => s.id === id)], "messages"); },
    finish(duration) {
      game({phase:"idle"});
      for (const name of players) {
        bump(name, "rooms");
        bump(name, "duration", duration);
      }
      return counters;
    },
  };
}

export function totals(values = {}) {
  return kinds.map(kind => {
    const row = {kind};
    for (const key of ["plays","wins","losses","draws","interrupted","finished"]) row[key] = values[kind+"_"+key] ?? 0;
    return row;
  });
}
