import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_INPUT,
  DEFAULT_STAFF,
  OPS_MODES,
  calculate,
  claimCheck,
  compareModes,
  sensitivity,
  type CalcInput,
  type OpsMode,
} from "../src/lib/lodge/calc";

// 화면 입력 단위(억·만원·%)로 들고 있다가 계산할 때 원·소수로 바꾼다.
// 모든 값은 URL 쿼리에 그대로 실어 링크로 공유할 수 있다.
interface Form {
  p: number; // 매입가 억
  r: number; // 객실
  a: number; // 평일 1박 원
  o: number; // 숙박 OCC %
  da: number; // 대실 1회 원
  dt: number; // 객실당 하루 대실 회전
  m: number; // 월매출 직접 입력 만원 (0 = 계산)
  claim: number; // 매도인 주장 월매출 만원
  c: number; // 공사비 만원/실
  ltv: number;
  ir: number;
  tax: number;
  br: number;
  ut: number;
  cl: number;
  ex: number;
  ota: number;
  ad: number; // 광고비 만원/월
  ot: number; // 기타 고정 만원/월
  s: number; // 선택한 운영형태 인건비·위탁 만원/월
  tm: number;
  wk: number;
  mode: OpsMode;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

const toForm = (i: CalcInput): Form => ({
  p: i.purchasePrice / 1e8,
  r: i.rooms,
  a: i.adrWeekday,
  o: r3(i.occ * 100),
  da: i.adrDaySpot,
  dt: i.daySpotTurns,
  m: 0,
  claim: 0,
  c: i.constructionPerRoom / 1e4,
  ltv: r3(i.ltv * 100),
  ir: r3(i.interestRate * 100),
  tax: r3(i.acqTaxRate * 100),
  br: r3(i.brokerRate * 100),
  ut: r3(i.utilitiesRate * 100),
  cl: r3(i.cleaningRate * 100),
  ex: r3(i.extraLaborRate * 100),
  ota: r3(i.otaRate * 100),
  ad: i.adCost / 1e4,
  ot: i.otherFixed / 1e4,
  s: i.staff[i.mode] / 1e4,
  tm: i.typeMixFactor,
  wk: i.weekendFactor,
  mode: i.mode,
});

const DEFAULT_FORM = toForm(DEFAULT_INPUT);

function toInput(f: Form): CalcInput {
  return {
    purchasePrice: f.p * 1e8,
    rooms: f.r,
    adrWeekday: f.a,
    occ: f.o / 100,
    adrDaySpot: f.da,
    daySpotTurns: f.dt,
    typeMixFactor: f.tm,
    weekendFactor: f.wk,
    monthlyRevenueOverride: f.m > 0 ? f.m * 1e4 : undefined,
    constructionPerRoom: f.c * 1e4,
    acqTaxRate: f.tax / 100,
    brokerRate: f.br / 100,
    ltv: f.ltv / 100,
    interestRate: f.ir / 100,
    utilitiesRate: f.ut / 100,
    cleaningRate: f.cl / 100,
    extraLaborRate: f.ex / 100,
    otaRate: f.ota / 100,
    adCost: f.ad * 1e4,
    otherFixed: f.ot * 1e4,
    mode: f.mode,
    staff: { ...DEFAULT_STAFF, [f.mode]: f.s * 1e4 },
  };
}

function readUrl(): Form {
  const q = new URLSearchParams(location.search);
  const f: Form = { ...DEFAULT_FORM };
  for (const k of Object.keys(f) as (keyof Form)[]) {
    const v = q.get(k);
    if (v == null) continue;
    if (k === "mode") {
      if (OPS_MODES.some((m) => m.id === v)) f.mode = v as OpsMode;
    } else if (Number.isFinite(Number(v))) {
      (f as unknown as Record<string, number>)[k] = Number(v);
    }
  }
  // 운영형태만 바꾼 링크면 그 형태의 기본 인건비를 쓴다
  if (!q.has("s")) f.s = DEFAULT_STAFF[f.mode] / 1e4;
  return f;
}

function writeUrl(f: Form) {
  const q = new URLSearchParams();
  for (const k of Object.keys(f) as (keyof Form)[]) {
    if (f[k] !== DEFAULT_FORM[k] && !(k === "s" && f.s === DEFAULT_STAFF[f.mode] / 1e4)) q.set(k, String(f[k]));
  }
  const s = q.toString();
  history.replaceState(null, "", s ? `?${s}` : location.pathname);
}

const won = (x: number) => {
  const sign = x < 0 ? "−" : "";
  const v = Math.abs(x);
  if (v >= 1e8) return `${sign}${(v / 1e8).toFixed(v >= 1e10 ? 0 : 2).replace(/\.?0+$/, "")}억`;
  return `${sign}${Math.round(v / 1e4).toLocaleString("ko-KR")}만`;
};
const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;

export function Calculator() {
  const [f, setF] = useState<Form>(readUrl);
  useEffect(() => writeUrl(f), [f]);
  const input = useMemo(() => toInput(f), [f]);
  const r = useMemo(() => calculate(input), [input]);
  const modes = useMemo(() => compareModes({ ...input, staff: DEFAULT_STAFF }), [input]);
  const occs = [0.5, 0.6, 0.7, 0.8, 0.9];
  const adrDeltas = [-0.2, -0.1, 0, 0.1, 0.2];
  const sens = useMemo(() => sensitivity(input, occs, adrDeltas), [input]);
  const claim = f.claim > 0 ? claimCheck(f.claim * 1e4, f.r, r.realizedAdr) : null;

  const set = <K extends keyof Form>(k: K) => (v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const num = (k: Exclude<keyof Form, "mode">, label: string, unit: string, step = 1, hint?: string) => (
    <label className="field">
      <span>{label}</span>
      <div className="inp">
        <input type="number" inputMode="decimal" step={step} value={f[k]} onChange={(e) => set(k)(Number(e.target.value))} />
        <em>{unit}</em>
      </div>
      {hint && <small>{hint}</small>}
    </label>
  );

  return (
    <div className="page">
      <header>
        <strong>숙박 투자 계산기</strong>
        <span className="sub">매입가·객실·요금·가동률로 월 순이익과 회수기간 보기</span>
        <button className="ghost" onClick={() => setF({ ...DEFAULT_FORM })}>초기화</button>
        <button className="ghost" onClick={() => navigator.clipboard?.writeText(location.href)}>링크 복사</button>
      </header>
      <main>
        <section className="form">
          <h2>매물</h2>
          {num("p", "매입가", "억", 0.1)}
          {num("r", "객실", "실")}
          {num("claim", "매도인 주장 월매출", "만원", 100, "입력하면 성립 조건을 검증합니다")}

          <h2>매출</h2>
          {num("a", "평일 스탠다드 1박", "원", 1000)}
          {num("o", "숙박 가동률(OCC)", "%")}
          <div className="row2">
            {num("da", "대실 1회", "원", 1000)}
            {num("dt", "대실 회전", "회/실·일", 0.1)}
          </div>
          <div className="row2">
            {num("tm", "타입 믹스 보정", "×", 0.01)}
            {num("wk", "주말 할증 보정", "×", 0.01)}
          </div>
          {num("m", "월매출 직접 입력", "만원", 100, "0이 아니면 요금·가동률 대신 사용")}

          <h2>자금</h2>
          <div className="row2">
            {num("ltv", "대출 LTV", "%")}
            {num("ir", "금리", "%", 0.1)}
          </div>
          <div className="row2">
            {num("tax", "취득세 등", "%", 0.1)}
            {num("br", "중개수수료", "%", 0.1)}
          </div>
          {num("c", "리모델링 공사비", "만원/실", 100)}

          <h2>운영</h2>
          <label className="field">
            <span>운영형태</span>
            <select value={f.mode} onChange={(e) => { const mode = e.target.value as OpsMode; setF((x) => ({ ...x, mode, s: DEFAULT_STAFF[mode] / 1e4 })); }}>
              {OPS_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>
          {num("s", "인건비·위탁비", "만원/월", 10)}
          <div className="row2">
            {num("cl", "청소", "% 매출", 0.1)}
            {num("ex", "파출·복리후생", "% 매출", 0.1)}
          </div>
          <div className="row2">
            {num("ut", "공과금·비품·세탁", "% 매출", 0.1)}
            {num("ota", "OTA 수수료", "% 매출", 0.1)}
          </div>
          <div className="row2">
            {num("ad", "광고비", "만원/월", 10)}
            {num("ot", "기타 고정비", "만원/월", 10)}
          </div>
        </section>

        <section className="result">
          <div className="kpis">
            <Kpi label="월매출" value={won(r.monthlyRevenue)} sub={r.revenueFromInput ? `실현 ADR ${Math.round(r.realizedAdr).toLocaleString("ko-KR")}원` : "직접 입력"} />
            <Kpi label="월 순이익" value={won(r.monthlyProfit)} sub={`이익률 ${pct(r.monthlyProfit / (r.monthlyRevenue || 1))}`} tone={r.monthlyProfit < 0 ? "bad" : "good"} />
            <Kpi label="ROE" value={pct(r.roe)} sub={`ROI ${pct(r.roi)}`} />
            <Kpi label="회수기간" value={r.paybackYears ? `${r.paybackYears.toFixed(1)}년` : "회수 불가"} sub={`자기자본 ${won(r.equity)}`} />
            <Kpi
              label="손익분기 가동률"
              value={r.breakEvenOcc == null ? "—" : r.breakEvenOcc > 1 ? "100% 초과" : pct(r.breakEvenOcc, 0)}
              sub={r.breakEvenOcc == null ? "월매출 직접 입력 중" : `현재 ${f.o}%`}
              tone={r.breakEvenOcc != null && r.breakEvenOcc > f.o / 100 ? "bad" : undefined}
            />
          </div>

          {claim && (
            <div className={`callout ${claim.impliedOcc > 0.9 ? "warn" : ""}`}>
              <b>주장 매출 검증</b> 월 {won(f.claim * 1e4)}이 되려면 {f.r}실이 30일 내내 만실이고 1박 {Math.round(claim.requiredAdrAtFull).toLocaleString("ko-KR")}원이어야 합니다.
              지금 실현 ADR 기준으로는 가동률 {pct(claim.impliedOcc, 0)}가 필요해 <b>{claim.verdict}</b>입니다. 매출 증빙(카드·PMS 정산)을 받아 보세요.
            </div>
          )}

          <h3>월 손익</h3>
          <table className="pl">
            <tbody>
              <tr className="sum"><td>매출</td><td>{won(r.monthlyRevenue)}</td><td>100%</td><td /></tr>
              {r.costs.map((c) => (
                <tr key={c.label}><td>{c.label}</td><td>−{won(c.monthly)}</td><td>{pct(c.monthly / (r.monthlyRevenue || 1))}</td><td className="note">{c.note}</td></tr>
              ))}
              <tr className="sum"><td>운영 지출 계</td><td>−{won(r.opex)}</td><td>{pct(r.opex / (r.monthlyRevenue || 1))}</td><td /></tr>
              <tr><td>금융이자</td><td>−{won(r.interest)}</td><td>{pct(r.interest / (r.monthlyRevenue || 1))}</td><td className="note">대출 {won(r.loan)} × {f.ir}%</td></tr>
              <tr className="sum total"><td>월 순이익</td><td>{won(r.monthlyProfit)}</td><td>{pct(r.monthlyProfit / (r.monthlyRevenue || 1))}</td><td className="note">연 {won(r.annualProfit)}</td></tr>
            </tbody>
          </table>

          <h3>사업비와 자금</h3>
          <table className="pl">
            <tbody>
              <tr><td>매입가</td><td>{won(f.p * 1e8)}</td></tr>
              <tr><td>취득세 등</td><td>{won(r.acqTax)}</td></tr>
              <tr><td>중개수수료</td><td>{won(r.brokerFee)}</td></tr>
              <tr><td>공사비</td><td>{won(r.construction)}</td></tr>
              <tr className="sum"><td>총사업비</td><td>{won(r.totalProject)}</td></tr>
              <tr><td>대출 (LTV {f.ltv}%)</td><td>{won(r.loan)}</td></tr>
              <tr className="sum"><td>자기자본</td><td>{won(r.equity)}</td></tr>
            </tbody>
          </table>

          <h3>운영형태별 비교 <small>기본 인건비 기준</small></h3>
          <table className="pl modes">
            <thead><tr><th>운영형태</th><th>월 순이익</th><th>ROE</th></tr></thead>
            <tbody>
              {modes.map((m) => (
                <tr key={m.mode} className={m.mode === f.mode ? "on" : ""}><td>{m.label}</td><td>{won(m.monthlyProfit)}</td><td>{pct(m.roe)}</td></tr>
              ))}
            </tbody>
          </table>

          <h3>민감도 <small>월 순이익 · 행 = 가동률, 열 = 평일 요금 변화</small></h3>
          {r.revenueFromInput ? (
            <table className="sens">
              <thead><tr><th /> {adrDeltas.map((d) => <th key={d}>{d === 0 ? "현재" : `${d > 0 ? "+" : ""}${d * 100}%`}</th>)}</tr></thead>
              <tbody>
                {occs.map((o, i) => (
                  <tr key={o}><th>{o * 100}%</th>{sens[i].map((v, j) => <td key={j} className={v < 0 ? "neg" : ""}>{won(v)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">월매출을 직접 입력하면 민감도 표는 쉽니다.</p>
          )}

          <p className="muted foot">
            월매출 = 평일 1박 × 타입 믹스 × 주말 할증 × 객실 × 가동률 × 30일 (+ 대실). 비용 요율은 중소형 숙박 직영 사례의 출발값이니 매물 실적에 맞게 바꾸세요. 감정평가가 아닌 추정입니다.
          </p>
        </section>
      </main>
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" }) {
  return (
    <div className={`kpi ${tone ?? ""}`}>
      <span>{label}</span>
      <b>{value}</b>
      {sub && <small>{sub}</small>}
    </div>
  );
}
