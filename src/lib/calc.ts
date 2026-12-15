import type { Band, Bundle, Complex, Offering, Region, RentTuple, TradeTuple } from "./types";

/** 전용면적 구간 (×100, 시작 포함·끝 제외) */
export const BAND_RANGE: Record<Band, [number, number]> = {
  "59": [5800, 6000],
  "84": [8300, 8500],
};
export const RADII = [1, 3, 5, 10, 15, 20] as const;
export type Radius = (typeof RADII)[number];
export type Scope = Radius | "sgg";
export const PYEONG_M2 = 3.3058;

/** "2026-12-12" → 20261212 */
export function ymdToInt(s: string): number {
  const d = s.replace(/[^0-9]/g, "").slice(0, 8);
  return d.length === 8 ? Number(d) : NaN;
}

/** ymd 에서 months 개월 전 같은 날 (말일 보정) */
export function monthsBefore(ymd: number, months: number): number {
  const y = Math.floor(ymd / 10000);
  const m = Math.floor((ymd % 10000) / 100);
  const d = ymd % 100;
  const total = y * 12 + (m - 1) - months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return ny * 10000 + nm * 100 + Math.min(d, last);
}

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}

/** 반올림 산술평균 (정수) */
export function mean(xs: number[]): number | null {
  if (xs.length === 0) return null;
  let sum = 0;
  for (const x of xs) sum += x;
  return Math.round(sum / xs.length);
}

export interface MaxTrade {
  amount: number;
  date: number;
  floor: number | null;
  complexIndex: number;
  area100: number;
}

/** 최고가: 금액 → 최근 날짜 → 높은 층 */
export function maxTrade(trades: TradeTuple[]): MaxTrade | null {
  let best: TradeTuple | null = null;
  for (const t of trades) {
    if (
      !best ||
      t[4] > best[4] ||
      (t[4] === best[4] && (t[1] > best[1] || (t[1] === best[1] && (t[3] ?? -1e6) > (best[3] ?? -1e6))))
    ) {
      best = t;
    }
  }
  return best ? { amount: best[4], date: best[1], floor: best[3], complexIndex: best[0], area100: best[2] } : null;
}

export function filterTrades(trades: TradeTuple[], band: Band, from: number, to?: number): TradeTuple[] {
  const [lo, hi] = BAND_RANGE[band];
  return trades.filter((t) => t[2] >= lo && t[2] < hi && t[1] >= from && (to === undefined || t[1] <= to));
}

export function filterRents(rents: RentTuple[], band: Band, from: number, to?: number): RentTuple[] {
  const [lo, hi] = BAND_RANGE[band];
  return rents.filter((t) => t[2] >= lo && t[2] < hi && t[1] >= from && (to === undefined || t[1] <= to));
}

export type SampleGrade = "insufficient" | "small" | "ok";
export function sampleGrade(n: number): SampleGrade {
  return n < 5 ? "insufficient" : n < 20 ? "small" : "ok";
}

export interface ComplexStat {
  i: number;
  name: string;
  umd: string;
  buildYear: string | null;
  count: number;
  median: number | null;
  mean: number | null;
  max: MaxTrade | null;
  lastDate: number;
  sample: SampleGrade;
}

export interface Summary {
  band: Band;
  from: number;
  to: number;
  trades: TradeTuple[];
  count: number;
  median: number | null;
  mean: number | null;
  max: MaxTrade | null;
  stats: ComplexStat[];
}

export function summarize(complexes: Complex[], trades: TradeTuple[], band: Band, asof: number, months: number): Summary {
  const from = monthsBefore(asof, months);
  const ts = filterTrades(trades, band, from, asof);
  const byComplex = new Map<number, TradeTuple[]>();
  for (const t of ts) {
    const arr = byComplex.get(t[0]);
    if (arr) arr.push(t);
    else byComplex.set(t[0], [t]);
  }
  const stats: ComplexStat[] = [];
  for (const [i, list] of byComplex) {
    const c = complexes[i];
    const amounts = list.map((t) => t[4]);
    stats.push({
      i,
      name: c?.name || `단지 ${i}`,
      umd: c?.umd ?? "",
      buildYear: c?.buildYear ?? null,
      count: list.length,
      median: median(amounts),
      mean: mean(amounts),
      max: maxTrade(list),
      lastDate: Math.max(...list.map((t) => t[1])),
      sample: sampleGrade(list.length),
    });
  }
  const amounts = ts.map((t) => t[4]);
  return { band, from, to: asof, trades: ts, count: ts.length, median: median(amounts), mean: mean(amounts), max: maxTrade(ts), stats };
}

export type RankKey = "median" | "max" | "count";
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function rank(stats: ComplexStat[], key: RankKey, minCount = 0, limit = 10): ComplexStat[] {
  const list = minCount > 1 ? stats.filter((s) => s.count >= minCount) : [...stats];
  list.sort((a, b) => {
    const primary =
      key === "median"
        ? (b.median ?? 0) - (a.median ?? 0) || b.count - a.count
        : key === "max"
          ? (b.max?.amount ?? 0) - (a.max?.amount ?? 0) || b.count - a.count
          : b.count - a.count || (b.median ?? 0) - (a.median ?? 0);
    return primary || cmp(a.name, b.name) || cmp(a.umd, b.umd);
  });
  return list.slice(0, limit);
}

/** 하버사인 거리 (km) */
export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return 12742.0176 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** 기준점에서 radiusKm 안에 걸칠 수 있는 시군구 코드 (기준 시군구가 맨 앞) */
export function nearbyLawds(regions: Region[], baseLawd: string, origin: [number, number], radiusKm: number): string[] {
  const out = [baseLawd];
  for (const r of regions) {
    if (r.lawd === baseLawd || !r.hasBundle || !r.c) continue;
    if (distanceKm(origin[0], origin[1], r.c[0], r.c[1]) <= radiusKm + r.r) out.push(r.lawd);
  }
  return out;
}

export interface MergedComplex extends Complex {
  lawd: string;
  sgg: string;
  distKm: number;
}
export interface MergedOffering extends Offering {
  lawd: string;
  sgg: string;
  distKm: number | null;
}
export interface Merged {
  complexes: MergedComplex[];
  trades: TradeTuple[];
  rents: RentTuple[];
  /** 전월세를 담은 묶음이 하나라도 있었는지 (없으면 화면에서 "자료 없음"으로 보여 준다) */
  hasRents: boolean;
  offerings: MergedOffering[];
  /** 좌표가 없어 반경 계산에서 빠진 단지·거래 수 */
  skipped: { complexes: number; trades: number };
  sggs: string[];
}

/** 여러 시군구 묶음을 반경 안의 단지만 남겨 하나로 합친다. 단지 번호는 새로 매긴다. */
export function mergeWithinRadius(bundles: Bundle[], origin: [number, number], radiusKm: number): Merged {
  const complexes: MergedComplex[] = [];
  const trades: TradeTuple[] = [];
  const rents: RentTuple[] = [];
  const offerings: MergedOffering[] = [];
  const sggs: string[] = [];
  const skipped = { complexes: 0, trades: 0 };
  let hasRents = false;
  for (const b of bundles) {
    const remap = new Map<number, number>();
    const noGeo = new Set<number>();
    b.complexes.forEach((c, idx) => {
      if (c.lat === null || c.lng === null || c.geo === "failed") {
        noGeo.add(idx);
        return;
      }
      const d = distanceKm(origin[0], origin[1], c.lat, c.lng);
      if (d > radiusKm) return;
      remap.set(idx, complexes.length);
      complexes.push({ ...c, lawd: b.meta.lawd, sgg: b.meta.sgg, distKm: d });
    });
    let any = false;
    for (const t of b.trades) {
      const ni = remap.get(t[0]);
      if (ni !== undefined) {
        trades.push([ni, t[1], t[2], t[3], t[4]]);
        any = true;
      } else if (noGeo.has(t[0])) skipped.trades++;
    }
    if (b.rents) {
      hasRents = true;
      for (const r of b.rents) {
        const ni = remap.get(r[0]);
        if (ni !== undefined) rents.push([ni, r[1], r[2], r[3], r[4], r[5]]);
      }
    }
    skipped.complexes += noGeo.size;
    if (any) sggs.push(b.meta.sgg);
    for (const o of b.offerings) {
      if (o.lat === null || o.lng === null) continue;
      const d = distanceKm(origin[0], origin[1], o.lat, o.lng);
      if (d <= radiusKm) offerings.push({ ...o, lawd: b.meta.lawd, sgg: b.meta.sgg, distKm: d });
    }
  }
  trades.sort((a, b) => a[1] - b[1]);
  rents.sort((a, b) => a[1] - b[1]);
  return { complexes, trades, rents, hasRents, offerings, skipped, sggs };
}

export interface GapStat {
  /** 같은 면적대·같은 기간 매매 */
  sale: { count: number; median: number | null; mean: number | null };
  /** 전세 (월세 0인 계약) */
  jeonse: { count: number; median: number | null; mean: number | null; max: number | null };
  /** 월세 계약 수 (갭 계산에는 쓰지 않음) */
  wolseCount: number;
  /** 매매 중위가 − 전세 중위가 (만원) */
  gap: number | null;
  /** 전세 중위가 ÷ 매매 중위가 (%, 소수 첫째 자리) */
  ratio: number | null;
  /** 둘 중 표본이 더 적은 쪽 기준 */
  sample: SampleGrade;
  /** 최근 계약순 전월세 (단지 상세 표용) */
  recentRents: RentTuple[];
}

/**
 * 한 단지의 갭과 전세가율. 매매와 전세 모두 같은 전용면적대(band)·같은 기간[from, to]의 중위가로 비교한다.
 * 중위가를 쓰는 건 층·향 차이로 튀는 거래 하나에 갭이 흔들리지 않게 하려는 것.
 */
export function gapStat(trades: TradeTuple[], rents: RentTuple[], complexIndex: number, band: Band, from: number, to: number): GapStat {
  const sales = filterTrades(trades, band, from, to).filter((t) => t[0] === complexIndex).map((t) => t[4]);
  const own = filterRents(rents, band, from, to).filter((r) => r[0] === complexIndex);
  const jeonse = own.filter((r) => r[5] === 0).map((r) => r[4]);
  const saleMed = median(sales);
  const jeonseMed = median(jeonse);
  const both = saleMed !== null && jeonseMed !== null && saleMed > 0;
  return {
    sale: { count: sales.length, median: saleMed, mean: mean(sales) },
    jeonse: { count: jeonse.length, median: jeonseMed, mean: mean(jeonse), max: jeonse.length ? Math.max(...jeonse) : null },
    wolseCount: own.length - jeonse.length,
    gap: both ? Math.round(saleMed - jeonseMed) : null,
    ratio: both ? Math.round((jeonseMed / saleMed) * 1000) / 10 : null,
    sample: sampleGrade(Math.min(sales.length, jeonse.length)),
    recentRents: [...own].sort((a, b) => b[1] - a[1]),
  };
}

export interface MonthPoint {
  ym: string;
  count: number;
  median: number | null;
  mean: number | null;
}

/** 기준월 포함 최근 n개월 월별 추이 */
export function monthly(trades: TradeTuple[], band: Band, asof: number, n = 12): MonthPoint[] {
  const y = Math.floor(asof / 10000);
  const m = Math.floor((asof % 10000) / 100);
  const yms: string[] = [];
  for (let k = n - 1; k >= 0; k--) {
    const t = y * 12 + (m - 1) - k;
    yms.push(`${Math.floor(t / 12)}${String((t % 12) + 1).padStart(2, "0")}`);
  }
  const buckets = new Map(yms.map((ym) => [ym, [] as number[]]));
  const [lo, hi] = BAND_RANGE[band];
  for (const t of trades) {
    if (t[2] < lo || t[2] >= hi) continue;
    buckets.get(String(Math.floor(t[1] / 100)))?.push(t[4]);
  }
  return yms.map((ym) => {
    const xs = buckets.get(ym)!;
    return { ym, count: xs.length, median: median(xs), mean: mean(xs) };
  });
}

/** 최근 years 년 안에 모집공고가 난 분양, 최신순 */
export function recentOfferings<T extends Offering>(offerings: T[], asof: number, years: number): T[] {
  const from = monthsBefore(asof, 12 * years);
  return offerings
    .filter((o) => {
      const d = ymdToInt(o.noticeDate);
      return Number.isFinite(d) && d >= from && d <= asof;
    })
    .sort((a, b) => cmp(b.noticeDate, a.noticeDate) || cmp(a.name, b.name));
}

/** 만원 → "9,500만" / "9.97억" */
export function fmtShort(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "-";
  const n = Math.round(v);
  if (Math.abs(n) < 10000) return `${n.toLocaleString("ko-KR")}만`;
  const hundredths = Math.floor((Math.abs(v) + 50) / 100);
  const eok = Math.floor(hundredths / 100);
  const rest = hundredths % 100;
  const frac = rest % 10 === 0 ? String(rest / 10) : String(rest).padStart(2, "0");
  return `${v < 0 ? "-" : ""}${eok}.${frac}억`;
}

/** 만원 → "9억 9,700만" */
export function fmtLong(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "-";
  const n = Math.round(v);
  const eok = Math.floor(n / 10000);
  const man = n % 10000;
  if (eok === 0) return `${man.toLocaleString("ko-KR")}만`;
  return man === 0 ? `${eok.toLocaleString("ko-KR")}억` : `${eok.toLocaleString("ko-KR")}억 ${man.toLocaleString("ko-KR")}만`;
}

export function fmtDate(ymd: number | null | undefined): string {
  if (!ymd) return "-";
  const s = String(ymd);
  return `${s.slice(0, 4)}.${s.slice(4, 6)}.${s.slice(6, 8)}`;
}
