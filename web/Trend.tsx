import type { MonthPoint } from "../src/lib/calc";
import { fmtShort } from "../src/lib/calc";

/** 월별 거래 건수(막대) + 중위가(선). 잠정 월은 점선 막대. */
export function Trend({ points, provisional, windowMonths }: { points: MonthPoint[]; provisional: string[]; windowMonths: number }) {
  const W = 640, H = 200, P = { l: 44, r: 52, t: 14, b: 26 };
  const iw = W - P.l - P.r, ih = H - P.t - P.b;
  const maxCount = Math.max(1, ...points.map((p) => p.count));
  const meds = points.map((p) => p.median).filter((v): v is number => v !== null);
  const lo = meds.length ? Math.min(...meds) * 0.95 : 0;
  const hi = meds.length ? Math.max(...meds) * 1.05 : 1;
  const bw = iw / points.length;
  const x = (i: number) => P.l + bw * i + bw / 2;
  const yMed = (v: number) => P.t + ih - ((v - lo) / (hi - lo || 1)) * ih;
  const line = points
    .map((p, i) => (p.median === null ? null : `${x(i)},${yMed(p.median)}`))
    .filter(Boolean)
    .join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="trend" role="img" aria-label="월별 거래 건수와 중위가">
      {points.map((p, i) => {
        const h = (p.count / maxCount) * ih;
        const inWindow = i >= points.length - windowMonths;
        const prov = provisional.includes(p.ym);
        return (
          <g key={p.ym}>
            {inWindow && <rect x={P.l + bw * i} y={P.t} width={bw} height={ih} className="trend-window" />}
            <rect x={x(i) - bw * 0.3} y={P.t + ih - h} width={bw * 0.6} height={h} className={prov ? "trend-bar prov" : "trend-bar"}>
              <title>{`${p.ym.slice(0, 4)}.${p.ym.slice(4)} · ${p.count}건 · 중위 ${fmtShort(p.median)}`}</title>
            </rect>
            {i % 2 === 1 && (
              <text x={x(i)} y={H - 8} className="trend-axis" textAnchor="middle">{`${p.ym.slice(2, 4)}.${p.ym.slice(4)}`}</text>
            )}
          </g>
        );
      })}
      <polyline points={line} className="trend-line" />
      {points.map((p, i) => (p.median === null ? null : <circle key={p.ym} cx={x(i)} cy={yMed(p.median)} r={3} className="trend-dot" />))}
      <text x={P.l - 6} y={P.t + 8} className="trend-axis" textAnchor="end">{maxCount}건</text>
      <text x={W - P.r + 6} y={P.t + 8} className="trend-axis">{fmtShort(hi)}</text>
      <text x={W - P.r + 6} y={P.t + ih} className="trend-axis">{fmtShort(lo)}</text>
    </svg>
  );
}
