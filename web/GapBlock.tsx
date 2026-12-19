import { fmtShort, type GapStat } from "../src/lib/calc";
import type { Band } from "../src/lib/types";

/** 단지 상세: 같은 면적대·같은 기간의 매매 중위가와 전세 중위가로 본 갭과 전세가율 */
export function GapBlock({ gap, hasRents, band, months }: { gap: GapStat; hasRents: boolean; band: Band; months: number }) {
  if (!hasRents) return <p className="fine gap-note">전월세 자료가 아직 없어 갭·전세가율을 계산하지 못했습니다.</p>;
  return (
    <div className="gap">
      <div className="gap-kpis">
        <div><span>매매 중위</span><b>{fmtShort(gap.sale.median)}</b><small>{gap.sale.count}건</small></div>
        <div><span>전세 중위</span><b>{fmtShort(gap.jeonse.median)}</b><small>{gap.jeonse.count}건</small></div>
        <div><span>갭</span><b>{fmtShort(gap.gap)}</b><small>매매 − 전세</small></div>
        <div>
          <span>전세가율</span>
          <b>{gap.ratio !== null ? `${gap.ratio.toFixed(1)}%` : "-"}</b>
          <small>{gap.sample === "ok" ? "전세 ÷ 매매" : gap.sample === "small" ? "표본 적음" : "표본부족"}</small>
        </div>
      </div>
      <p className="fine">
        전용 {band}㎡대 · 최근 {months}개월 중위가 기준
        {gap.wolseCount > 0 && ` · 월세 ${gap.wolseCount}건은 갭 계산에서 뺐습니다`}
        {gap.jeonse.count === 0 && " · 이 기간 전세 계약이 없습니다"}
      </p>
    </div>
  );
}
