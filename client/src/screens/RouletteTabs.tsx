import "./roulette.css";

export function RouletteTabs({ outing, select }: { outing: boolean; select: (value: boolean) => void }) {
  return <div className="roulette-tabs" role="group" aria-label="룰렛 종류">
    <button aria-pressed={!outing} onClick={() => select(false)}><span aria-hidden="true">🍙</span>뭐 먹을까냥?</button>
    <button aria-pressed={outing} onClick={() => select(true)}><span aria-hidden="true">🎡</span>뭐 할까냥?</button>
  </div>;
}
