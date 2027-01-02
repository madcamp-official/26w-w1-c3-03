import type { RankProps } from "./RankingScreen";
import { bestRecord, formatRecord, type SoloKind } from "./soloRecords";

export function YachtSummary({ total, title }: { total: number; title: string }) {
  const best = bestRecord("yacht");
  return <div className="yacht-summary" role="status">
    <div><span>최종 점수</span><strong>{total}점</strong></div>
    <div><h2>{title}</h2>{best !== undefined && <span>내 최고 기록 {best}점</span>}</div>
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
