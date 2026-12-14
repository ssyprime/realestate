/**
 * 전월세를 쓰는 계산: 단지 면적별 매매·전세 비교(갭·전세가율), 가격대별 수익표, 지도 신호.
 * 금액 단위는 모두 만원.
 */
import { BAND_RANGE, median, monthsBefore } from "./calc";
import type { Band, RentTuple, TradeTuple } from "./types";

/** 같은 주택형으로 볼 전용면적 차이 (×100, 1㎡) */
const SAME_TYPE = 100;
/** 유사면적: 기준 면적의 ±10% */
const SIMILAR = 0.1;

export const isJeonse = (r: RentTuple) => r[5] === 0;
/** 전세가 비교에 쓰는 거래: 전세 + 갱신이 아닌 계약 (갱신은 5% 상한 때문에 시세보다 낮다) */
export const jeonseForPrice = (r: RentTuple) => r[5] === 0 && r[6] === 0;

/** 면적 목록을 1㎡ 안쪽끼리 묶어, 묶음마다 가장 흔한 면적을 대표로 돌려준다 (오름차순) */
export function areaTypes(areas100: number[]): number[] {
  const sorted = [...areas100].sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const a of sorted) {
    const g = groups[groups.length - 1];
    if (g && a - g[0] <= SAME_TYPE) g.push(a);
    else groups.push([a]);
  }
  return groups.map((g) => {
    const freq = new Map<number, number>();
    for (const a of g) freq.set(a, (freq.get(a) ?? 0) + 1);
    return [...freq].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0][0];
  });
}

const sameType = (a: number, type: number) => Math.abs(a - type) <= SAME_TYPE;
const similar = (a: number, type: number) => Math.abs(a - type) <= type * SIMILAR;

export interface SideStat {
  count: number;
  median: number | null;
  /** 높은 금액 순 최대 3건 [금액, 계약일, 층] */
  top3: [number, number, number | null][];
}
function side(list: { amount: number; date: number; floor: number | null }[]): SideStat {
  const top3 = [...list]
    .sort((a, b) => b.amount - a.amount || b.date - a.date)
    .slice(0, 3)
    .map((x) => [x.amount, x.date, x.floor] as [number, number, number | null]);
  return { count: list.length, median: median(list.map((x) => x.amount)), top3 };
}

export interface GapRow {
  area100: number;
  sale: SideStat;
  jeonse: SideStat;
  /** 매매 중위 − 전세 중위 */
  gap: number | null;
  /** 전세 중위 ÷ 매매 중위 (0~1) */
  ratio: number | null;
  /** 월세: 보증금 중위, 월세 중위, 건수 */
  wolse: { count: number; deposit: number | null; monthly: number | null };
}

function gapRow(area100: number, ts: TradeTuple[], rs: RentTuple[]): GapRow {
  const sale = side(ts.map((t) => ({ amount: t[4], date: t[1], floor: t[3] })));
  const jeonse = side(rs.filter(jeonseForPrice).map((r) => ({ amount: r[4], date: r[1], floor: r[3] })));
  const wol = rs.filter((r) => r[5] > 0);
  const gap = sale.median !== null && jeonse.median !== null ? sale.median - jeonse.median : null;
  const ratio = sale.median && jeonse.median !== null ? jeonse.median / sale.median : null;
  return {
    area100, sale, jeonse, gap, ratio,
    wolse: { count: wol.length, deposit: median(wol.map((r) => r[4])), monthly: median(wol.map((r) => r[5])) },
  };
}

export interface ComplexGap {
  /** 이 단지의 주택형별 (동일면적) */
  types: GapRow[];
  /** 분석 범위 안 다른 단지 포함, 주택형 면적 ±10% (유사면적) */
  similar: GapRow[];
  from: number;
}

/**
 * 단지 하나의 주택형별 매매·전세 비교.
 * trades/rents 는 분석 범위 전체 (같은 단지 번호 체계), months 개월 안 거래만 쓴다.
 */
export function complexGap(i: number, trades: TradeTuple[], rents: RentTuple[], asof: number, months: number): ComplexGap {
  const from = monthsBefore(asof, months);
  const ts = trades.filter((t) => t[1] >= from && t[1] <= asof);
  const rs = rents.filter((r) => r[1] >= from && r[1] <= asof);
  const ownT = ts.filter((t) => t[0] === i);
  const ownR = rs.filter((r) => r[0] === i);
  const types = areaTypes([...ownT.map((t) => t[2]), ...ownR.map((r) => r[2])]);
  return {
    from,
    types: types.map((a) => gapRow(a, ownT.filter((t) => sameType(t[2], a)), ownR.filter((r) => sameType(r[2], a)))),
    similar: types.map((a) => gapRow(a, ts.filter((t) => similar(t[2], a)), rs.filter((r) => similar(r[2], a)))),
  };
}

/**
 * 1주택자 주택 취득세율(지방교육세 포함, %): 6억 이하 1.1, 6~9억 구간 비례, 9억 초과 3.3.
 * 전용 85㎡ 초과 농어촌특별세(0.2)·다주택 중과는 넣지 않았다.
 */
export function acqTaxPct(price: number): number {
  const eok = price / 10000;
  if (eok <= 6) return 1.1;
  if (eok > 9) return 3.3;
  const base = (eok * 2) / 3 - 3; // 취득세율 %
  return Math.round(base * 1.1 * 100) / 100;
}

export interface Scenario {
  /** 기준가 대비 % (−10, −5, 0, …) */
  delta: number;
  price: number;
  tax: number;
  /** 전세 끼고 살 때 필요한 현금 = 매수가 + 취득세 − 전세 */
  cashJeonse: number | null;
  /** 월세 놓을 때 필요한 현금 = 매수가 + 취득세 − 월세 보증금 */
  cashWolse: number | null;
  /** 월세 연수익률(%) = 월세 × 12 ÷ 필요 현금 */
  yieldPct: number | null;
}

export function scenarios(
  base: number,
  jeonse: number | null,
  wolse: { deposit: number | null; monthly: number | null },
  taxPct: number | null = null,
  deltas: number[] = [-10, -5, 0, 5, 10],
): Scenario[] {
  return deltas.map((delta) => {
    const price = Math.round((base * (100 + delta)) / 100);
    const tax = Math.round((price * (taxPct ?? acqTaxPct(price))) / 100);
    const cashJeonse = jeonse !== null ? price + tax - jeonse : null;
    const cashWolse = wolse.deposit !== null && wolse.monthly !== null ? price + tax - wolse.deposit : null;
    const yieldPct = cashWolse !== null && cashWolse > 0 && wolse.monthly ? (wolse.monthly * 12 * 100) / cashWolse : null;
    return { delta, price, tax, cashJeonse, cashWolse, yieldPct };
  });
}

/* ---------------- 지도 신호 ---------------- */

export interface Signal {
  /** 최근 recentDays 안 거래가 같은 주택형 이전 최고가 이상 */
  newHigh: boolean;
  /** 최근 거래가 같은 주택형 최고가 대비 몇 % (음수면 하락) */
  fromPeak: number | null;
  /** 해당 면적대 최근 months 개월 전세 중위 ÷ 매매 중위 */
  ratio: number | null;
  gap: number | null;
}

/**
 * 면적대(band) 안에서 단지별 신호를 계산한다.
 * trades 는 36개월 전체, rents 는 수집된 전체. 매매·전세 중위는 최근 months 개월.
 */
export function signals(trades: TradeTuple[], rents: RentTuple[], band: Band, asof: number, months: number, recentDays = 30): Map<number, Signal> {
  const [lo, hi] = BAND_RANGE[band];
  const from = monthsBefore(asof, months);
  const recentFrom = Number(
    new Date(Date.UTC(Math.floor(asof / 10000), Math.floor((asof % 10000) / 100) - 1, (asof % 100) - recentDays))
      .toISOString().slice(0, 10).replaceAll("-", ""),
  );
  const byC = new Map<number, TradeTuple[]>();
  for (const t of trades) {
    if (t[2] < lo || t[2] >= hi || t[1] > asof) continue;
    const a = byC.get(t[0]);
    if (a) a.push(t);
    else byC.set(t[0], [t]);
  }
  const rentByC = new Map<number, number[]>();
  for (const r of rents) {
    if (r[2] < lo || r[2] >= hi || r[1] < from || r[1] > asof || !jeonseForPrice(r)) continue;
    const a = rentByC.get(r[0]);
    if (a) a.push(r[4]);
    else rentByC.set(r[0], [r[4]]);
  }
  const out = new Map<number, Signal>();
  for (const [i, list] of byC) {
    list.sort((a, b) => a[1] - b[1]);
    const last = list[list.length - 1];
    // 같은 주택형(±1㎡) 기준 최고가
    const same = list.filter((t) => sameType(t[2], last[2]));
    const prior = same.slice(0, -1);
    const priorMax = prior.length ? Math.max(...prior.map((t) => t[4])) : null;
    const peak = Math.max(...same.map((t) => t[4]));
    const newHigh = last[1] >= recentFrom && priorMax !== null && last[4] >= priorMax;
    const fromPeak = same.length > 1 ? ((last[4] - peak) / peak) * 100 : null;
    const saleMed = median(list.filter((t) => t[1] >= from).map((t) => t[4]));
    const jeonseMed = median(rentByC.get(i) ?? []);
    out.set(i, {
      newHigh,
      fromPeak,
      ratio: saleMed && jeonseMed !== null ? jeonseMed / saleMed : null,
      gap: saleMed !== null && jeonseMed !== null ? saleMed - jeonseMed : null,
    });
  }
  return out;
}

export type SignalFilter = "all" | "high" | "drop" | "ratio" | "gap";
export const DROP_PCT = -10;
export const RATIO_HIGH = 0.7;

export function matchSignal(s: Signal | undefined, f: SignalFilter, gapMax: number): boolean {
  if (f === "all") return true;
  if (!s) return false;
  if (f === "high") return s.newHigh;
  if (f === "drop") return s.fromPeak !== null && s.fromPeak <= DROP_PCT;
  if (f === "ratio") return s.ratio !== null && s.ratio >= RATIO_HIGH;
  return s.gap !== null && s.gap <= gapMax;
}

/** 지도 점 색: 신고가 > 고점 대비 하락 > 전세가율 높음 > 없음 */
export function signalTone(s: Signal | undefined): "high" | "drop" | "ratio" | null {
  if (!s) return null;
  if (s.newHigh) return "high";
  if (s.fromPeak !== null && s.fromPeak <= DROP_PCT) return "drop";
  if (s.ratio !== null && s.ratio >= RATIO_HIGH) return "ratio";
  return null;
}
