import type { IndexSeries } from "../src/lib/types";

/** 부동산원 주간 매매·전세 지수 (최근 52주) */
export function IndexChart({ sale, jeonse }: { sale: IndexSeries | null; jeonse: IndexSeries | null }) {
  const s = sale?.points.slice(-52) ?? [];
  const j = jeonse?.points.slice(-52) ?? [];
  if (!s.length && !j.length) return <p className="fine">이 지역 지수가 없습니다</p>;
  const W = 640, H = 170, P = { l: 44, r: 60, t: 12, b: 24 };
  const iw = W - P.l - P.r, ih = H - P.t - P.b;
  const weeks = [...new Set([...s, ...j].map((p) => p[0]))].sort();
  const vals = [...s, ...j].map((p) => p[1]);
  const lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo) * 0.1 || 0.5;
  const x = (w: string) => P.l + (weeks.indexOf(w) / Math.max(1, weeks.length - 1)) * iw;
  const y = (v: number) => P.t + ih - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * ih;
  const line = (pts: [string, number][]) => pts.map((p) => `${x(p[0])},${y(p[1])}`).join(" ");
  const last = (pts: [string, number][]) => pts[pts.length - 1];
  const chg = (pts: [string, number][], n: number) => (pts.length > n ? ((pts[pts.length - 1][1] / pts[pts.length - 1 - n][1]) - 1) * 100 : null);
  const fmtChg = (v: number | null) => (v === null ? "-" : `${v > 0 ? "+" : ""}${v.toFixed(2)}%`);
  const wk = (w: string) => `${w.slice(2, 4)}.${w.slice(4)}주`;
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} className="trend" role="img" aria-label="주간 매매·전세 가격지수">
        <polyline points={line(s)} className="idx-sale" />
        <polyline points={line(j)} className="idx-jeonse" />
        {s.length > 0 && <text x={W - P.r + 6} y={y(last(s)[1]) + 4} className="trend-axis idx-sale-text">매매 {last(s)[1].toFixed(1)}</text>}
        {j.length > 0 && <text x={W - P.r + 6} y={y(last(j)[1]) + 4} className="trend-axis idx-jeonse-text">전세 {last(j)[1].toFixed(1)}</text>}
        <text x={P.l - 6} y={P.t + 8} className="trend-axis" textAnchor="end">{(hi + pad).toFixed(1)}</text>
        <text x={P.l - 6} y={P.t + ih} className="trend-axis" textAnchor="end">{(lo - pad).toFixed(1)}</text>
        {weeks.length > 0 && <text x={P.l} y={H - 6} className="trend-axis">{wk(weeks[0])}</text>}
        {weeks.length > 0 && <text x={P.l + iw} y={H - 6} className="trend-axis" textAnchor="end">{wk(weeks[weeks.length - 1])}</text>}
      </svg>
      <p className="fine">
        {sale?.name ?? jeonse?.name} · 매매 1주 {fmtChg(chg(s, 1))} / 4주 {fmtChg(chg(s, 4))} / 52주 {fmtChg(chg(s, 51))} · 전세 1주 {fmtChg(chg(j, 1))} / 4주 {fmtChg(chg(j, 4))}
      </p>
    </>
  );
}
