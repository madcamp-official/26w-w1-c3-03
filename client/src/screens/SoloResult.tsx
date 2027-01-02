import type { RankProps } from "./RankingScreen";
import { bestRecord, formatRecord, type SoloKind } from "./soloRecords";

export function YachtSummary({ total, title }: { total: number; title: string }) {
  const best = bestRecord("yacht");
  return <div className="yacht-summary" role="status">
    <div><span>최종 점수</span><strong>{total}점</strong></div>
    <div><h2>{title}</h2>{best !== undefined && <span>내 최고 기록 {best}점</span>}</div>
  </div>;
}

// PC에서 점수를 겨루는 게임이 끝났을 때 보여 주는 상자. previous는 이번 판 전의 최고 기록이다.
export function Trophy({ total, fresh, previous, done }: { total: number; fresh: boolean; previous?: number; done: string }) {
  return <div className="pc-trophy" role="status">
    <h2>{fresh ? previous ? "최고 기록을 깼다냥!" : "첫 기록이다냥!" : done}</h2>
    <strong>{total}점</strong>
    {previous !== undefined && <p>{fresh ? "이전 최고 기록보다 " + (total - previous) + "점 높아요" : "최고 기록 " + previous + "점"}</p>}
  </div>;
}

// 1인용 게임이 끝났을 때의 기록과 다시 하기 버튼. value가 없으면 기록하지 않은 판이다.
// 랭킹이 있는 게임은 이번 판의 점수를 rank로 받는다.
export function SoloResult({ kind, value, fresh, again, rank }: {
  kind: SoloKind; value?: number; fresh?: boolean; again: () => void;
  rank?: RankProps & { scores: number[] };
}) {
  const best = bestRecord(kind);
  return <div className="solo-result">
    {kind !== "yacht" && <p role="status">{value !== undefined && <>이번 기록 <b>{formatRecord(kind, value)}</b></>}
      {fresh ? <em>최고 기록!</em> : best !== undefined && <span>최고 {formatRecord(kind, best)}</span>}</p>}
    <div className="game-actions">
      {rank && value !== undefined && <button onClick={() => rank.onRank(rank.scores, value)}>{!value || rank.registered === rank.scores ? "랭킹 보기" : "랭킹 등록"}</button>}
      <button onClick={again}>한 판 더</button>
    </div>
  </div>;
}
