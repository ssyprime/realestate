/**
 * 주간 랭킹: 매일 배치에서 '새로 공개된' 매매 거래를 찾아 이전 거래와 비교해 둔다.
 *
 * 국토부 자료는 계약 후 30일 안에 신고되므로 계약일로는 '이번 주 소식'을 알 수 없다.
 * 그래서 다시 받은 달의 원본을 지난번 원본과 비교해, 처음 보이는 거래에 공개일(seen)을 붙인다.
 * weekly.json 에는 최근 KEEP_DAYS 일 동안 공개된 거래만 남긴다.
 */
import { median, monthsBefore } from "../src/lib/calc";
import type { Bundle, WeeklyEntry } from "../src/lib/types";
import type { RawRent, RawTrade } from "./molit";

export const KEEP_DAYS = 14;

const sig = (t: RawTrade) => `${t.aptSeq}|${t.aptNm}|${t.ymd}|${t.area100}|${t.floor}|${t.amount}`;

/** fresh 에는 있고 old 에는 없는 거래 (같은 내용 거래가 여러 건이면 개수 차이만큼) */
export function newlySeen(old: RawTrade[], fresh: RawTrade[]): RawTrade[] {
  const left = new Map<string, number>();
  for (const t of old) left.set(sig(t), (left.get(sig(t)) ?? 0) + 1);
  const out: RawTrade[] = [];
  for (const t of fresh) {
    const k = sig(t);
    const n = left.get(k) ?? 0;
    if (n > 0) left.set(k, n - 1);
    else out.push(t);
  }
  return out;
}

const keyOf = (t: { aptSeq: string; umdNm: string; jibun: string; aptNm: string }) => t.aptSeq || `${t.umdNm}|${t.jibun}|${t.aptNm}`;
const sameType = (a: number, b: number) => Math.abs(a - b) <= 100;

/**
 * 새로 공개된 거래마다 같은 단지·같은 주택형(±1㎡)의 이전 최고가·직전 거래·전세 중위를 붙인다.
 * raw 는 그 시군구 36개월 전체, bundle 은 같은 raw 로 만든 묶음 (좌표용).
 */
export function weeklyEntries(
  fresh: RawTrade[],
  raw: RawTrade[],
  rents: RawRent[],
  bundle: Bundle,
  seen: string,
  asofInt: number,
): WeeklyEntry[] {
  if (!fresh.length) return [];
  const byKey = new Map<string, RawTrade[]>();
  for (const t of raw) {
    const k = keyOf(t);
    const a = byKey.get(k);
    if (a) a.push(t);
    else byKey.set(k, [t]);
  }
  // buildBundle 과 같은 순서로 단지 번호를 매긴다
  const idx = new Map<string, number>();
  for (const t of raw) if (!idx.has(keyOf(t))) idx.set(keyOf(t), idx.size);
  const rentFrom = monthsBefore(asofInt, 12);

  const out: WeeklyEntry[] = [];
  for (const t of fresh) {
    const k = keyOf(t);
    const c = bundle.complexes[idx.get(k) ?? -1];
    if (!c) continue;
    const hist = (byKey.get(k) ?? []).filter((x) => x !== t && sameType(x.area100, t.area100) && x.ymd <= t.ymd);
    hist.sort((a, b) => a.ymd - b.ymd);
    let prevMax: RawTrade | null = null;
    for (const x of hist) if (!prevMax || x.amount > prevMax.amount) prevMax = x;
    const prevLast = hist[hist.length - 1] ?? null;
    const jeonse = median(
      rents
        .filter((r) => keyOf(r) === k || (r.umdNm === t.umdNm && r.jibun === t.jibun))
        .filter((r) => r.monthly === 0 && !r.renew && r.ymd >= rentFrom && sameType(r.area100, t.area100))
        .map((r) => r.deposit),
    );
    out.push({
      lawd: bundle.meta.lawd, sgg: bundle.meta.sgg, sido: bundle.meta.sido,
      name: c.name, umd: c.umd, lat: c.lat, lng: c.lng,
      ymd: t.ymd, area100: t.area100, floor: t.floor, amount: t.amount,
      prevMax: prevMax ? [prevMax.amount, prevMax.ymd] : null,
      prevLast: prevLast ? [prevLast.amount, prevLast.ymd] : null,
      jeonse,
      seen,
    });
  }
  return out;
}

/** 지난 목록에 이번 결과를 합친다: 이번에 다룬 시군구의 같은 날 항목은 바꾸고, KEEP_DAYS 보다 오래된 것은 버린다 */
export function mergeWeekly(prev: WeeklyEntry[], add: WeeklyEntry[], processed: ReadonlySet<string>, seen: string): WeeklyEntry[] {
  const cut = new Date(`${seen}T00:00:00Z`);
  cut.setUTCDate(cut.getUTCDate() - KEEP_DAYS);
  const from = cut.toISOString().slice(0, 10);
  const kept = prev.filter((e) => e.seen > from && !(e.seen === seen && processed.has(e.lawd)));
  return [...kept, ...add].sort((a, b) => b.seen.localeCompare(a.seen) || b.amount - a.amount);
}
