import { useEffect, useMemo, useState } from "react";
import { fmtDate, fmtLong, fmtShort, type ComplexStat } from "../src/lib/calc";
import { acqTaxPct, complexGap, scenarios, type GapRow } from "../src/lib/rent";
import type { RentTuple, TradeTuple } from "../src/lib/types";

const pct = (v: number | null) => (v === null ? "-" : `${Math.round(v * 100)}%`);
const m2 = (a100: number) => `${(a100 / 100).toFixed(2)}㎡`;

/** 단지 상세: 주택형별 매매·전세 비교(갭·전세가율), 가격대별 수익표, 거래 내역 */
export function Detail(props: {
  stat: ComplexStat;
  trades: TradeTuple[]; // 분석 범위 전체 (36개월)
  rents: RentTuple[];
  hasRents: boolean;
  asof: number;
  months: number;
  windowTrades: TradeTuple[]; // 현재 면적대·기간 안 이 단지 거래 (최신순)
  onClose: () => void;
}) {
  const { stat, trades, rents, asof, months } = props;
  const [view, setView] = useState<"gap" | "calc" | "deals">("gap");
  const gap = useMemo(() => complexGap(stat.i, trades, rents, asof, 12), [stat.i, trades, rents, asof]);
  const [typeIdx, setTypeIdx] = useState(0);
  useEffect(() => {
    // 기본 주택형: 거래가 가장 많은 것
    const best = gap.types.reduce((b, r, k, arr) => (r.sale.count > arr[b].sale.count ? k : b), 0);
    setTypeIdx(best);
  }, [gap]);
  const row: GapRow | undefined = gap.types[typeIdx];

  return (
    <div className="detail">
      <div className="title">
        <b>{stat.name}</b>
        <button className="ghost" onClick={props.onClose}>닫기</button>
      </div>
      <nav className="tabs small">
        <button className={view === "gap" ? "on" : ""} onClick={() => setView("gap")}>시세·갭</button>
        <button className={view === "calc" ? "on" : ""} onClick={() => setView("calc")}>가격대별 수익</button>
        <button className={view === "deals" ? "on" : ""} onClick={() => setView("deals")}>거래 {props.windowTrades.length}</button>
      </nav>

      {view !== "deals" && !props.hasRents && (
        <p className="fine warn-text">전월세 자료가 아직 없습니다. 전월세 수집이 시작되면 전세가·갭이 채워집니다.</p>
      )}

      {view === "gap" && (
        <>
          <table>
            <thead><tr><th>전용</th><th>매매 중위</th><th>전세 중위</th><th>갭</th><th>전세가율</th></tr></thead>
            <tbody>
              {gap.types.map((r, k) => (
                <tr key={r.area100} className={k === typeIdx ? "sel" : ""} onClick={() => setTypeIdx(k)}>
                  <td>{m2(r.area100)}</td>
                  <td>{fmtShort(r.sale.median)}<small> ({r.sale.count})</small></td>
                  <td>{fmtShort(r.jeonse.median)}<small> ({r.jeonse.count})</small></td>
                  <td>{fmtShort(r.gap)}</td>
                  <td>{pct(r.ratio)}</td>
                </tr>
              ))}
              {!gap.types.length && <tr><td colSpan={5}>최근 12개월 거래가 없습니다</td></tr>}
            </tbody>
          </table>
          {row && (
            <>
              <h4>{m2(row.area100)} 동일면적 상위 3건</h4>
              <table>
                <thead><tr><th>구분</th><th>금액</th><th>계약일</th><th>층</th></tr></thead>
                <tbody>
                  {row.sale.top3.map(([a, d, f], k) => <tr key={`s${k}`}><td>매매</td><td>{fmtLong(a)}</td><td>{fmtDate(d)}</td><td>{f ?? "-"}</td></tr>)}
                  {row.jeonse.top3.map(([a, d, f], k) => <tr key={`j${k}`}><td>전세</td><td>{fmtLong(a)}</td><td>{fmtDate(d)}</td><td>{f ?? "-"}</td></tr>)}
                </tbody>
              </table>
              <h4>유사면적(±10%) 분석 범위 전체</h4>
              <SimilarRow r={gap.similar[typeIdx]} />
            </>
          )}
          <p className="fine">최근 12개월 ({fmtDate(gap.from)}~) · 전세는 신규 계약만 (갱신 계약·월세 제외) · 갭 = 매매 중위 − 전세 중위</p>
        </>
      )}

      {view === "calc" && row && <Calc row={row} />}
      {view === "calc" && !row && <p className="fine">최근 12개월 거래가 없어 계산할 수 없습니다</p>}

      {view === "deals" && (
        <>
          <table>
            <thead><tr><th>계약일</th><th>전용㎡</th><th>층</th><th>거래가</th></tr></thead>
            <tbody>
              {props.windowTrades.map((t, k) => (
                <tr key={k}><td>{fmtDate(t[1])}</td><td>{(t[2] / 100).toFixed(2)}</td><td>{t[3] ?? "-"}</td><td>{fmtLong(t[4])}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="fine">현재 면적대·최근 {months}개월 매매</p>
        </>
      )}
    </div>
  );
}

function SimilarRow({ r }: { r: GapRow | undefined }) {
  if (!r) return null;
  return (
    <table>
      <thead><tr><th>매매 중위</th><th>전세 중위</th><th>갭</th><th>전세가율</th></tr></thead>
      <tbody>
        <tr>
          <td>{fmtShort(r.sale.median)}<small> ({r.sale.count})</small></td>
          <td>{fmtShort(r.jeonse.median)}<small> ({r.jeonse.count})</small></td>
          <td>{fmtShort(r.gap)}</td>
          <td>{pct(r.ratio)}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** 만원 입력: "9.5억", "95000", "9억 5000" 모두 받는다 */
function parseMan(s: string): number | null {
  const t = s.replace(/[,\s]/g, "");
  const m = t.match(/^(\d+(?:\.\d+)?)억(\d+)?만?$/);
  if (m) return Math.round(Number(m[1]) * 10000 + Number(m[2] ?? 0));
  const n = Number(t.replace(/만$/, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function Calc({ row }: { row: GapRow }) {
  const [priceText, setPriceText] = useState("");
  const [taxText, setTaxText] = useState("");
  useEffect(() => {
    setPriceText(row.sale.median !== null ? String(Math.round(row.sale.median)) : "");
    setTaxText("");
  }, [row]);
  const base = parseMan(priceText);
  const tax = taxText.trim() === "" ? null : Number(taxText);
  const rows = base ? scenarios(base, row.jeonse.median, row.wolse, tax !== null && Number.isFinite(tax) ? tax : null) : [];
  return (
    <>
      <div className="calc-inputs">
        <label>기준 매수가(만원)<input value={priceText} onChange={(e) => setPriceText(e.target.value)} inputMode="numeric" /></label>
        <label>취득세 %<input value={taxText} placeholder={base ? `자동 ${acqTaxPct(base)}` : "자동"} onChange={(e) => setTaxText(e.target.value)} inputMode="decimal" /></label>
      </div>
      <p className="fine">
        전세 {fmtShort(row.jeonse.median)} · 월세 보증금 {fmtShort(row.wolse.deposit)} / 월 {row.wolse.monthly !== null ? `${Math.round(row.wolse.monthly)}만` : "-"} ({row.wolse.count}건) · {m2(row.area100)} 최근 12개월 중위
      </p>
      <table>
        <thead><tr><th>매수가</th><th>취득세</th><th>전세 낀 현금</th><th>월세 현금</th><th>수익률</th></tr></thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.delta} className={s.delta === 0 ? "sel" : ""}>
              <td>{fmtShort(s.price)}<small> {s.delta > 0 ? `+${s.delta}` : s.delta}%</small></td>
              <td>{fmtShort(s.tax)}</td>
              <td>{fmtShort(s.cashJeonse)}</td>
              <td>{fmtShort(s.cashWolse)}</td>
              <td>{s.yieldPct !== null ? `${s.yieldPct.toFixed(1)}%` : "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="fine">취득세 자동값은 1주택·전용 85㎡ 이하 기준(지방교육세 포함). 다주택 중과·중개보수·대출이자는 빠져 있어 실제 필요 현금은 더 큽니다. 월세 수익률 = 월세×12 ÷ 필요 현금.</p>
    </>
  );
}
