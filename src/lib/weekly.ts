/** 주간 랭킹·지수 화면 계산 (금액 만원) */
import type { IndexSeries, Region, WeeklyEntry } from "./types";

export type WeeklyKind = "high" | "up" | "down" | "top";
export type WeeklyArea = "all" | "서울" | "경기" | "인천" | "sgg";

/** 직전 거래 대비 변동률 % */
export const changePct = (e: WeeklyEntry) => (e.prevLast ? ((e.amount - e.prevLast[0]) / e.prevLast[0]) * 100 : null);
/** 이전 최고가 대비 % (0 이상이면 신고가) */
export const vsPeakPct = (e: WeeklyEntry) => (e.prevMax ? ((e.amount - e.prevMax[0]) / e.prevMax[0]) * 100 : null);

/** 공개일이 seen 기준 최근 days 일 안인 거래 */
export function recentEntries(entries: WeeklyEntry[], asof: string, days = 7): WeeklyEntry[] {
  const d = new Date(`${asof}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  const from = d.toISOString().slice(0, 10);
  return entries.filter((e) => e.seen > from);
}

export function rankWeekly(entries: WeeklyEntry[], kind: WeeklyKind, area: WeeklyArea, lawd: string | null, limit = 20): WeeklyEntry[] {
  let list = entries.filter((e) =>
    area === "all" ? true : area === "sgg" ? e.lawd === lawd : e.sido.startsWith(area),
  );
  if (kind === "high") {
    list = list.filter((e) => (vsPeakPct(e) ?? -1) >= 0);
    list.sort((a, b) => (vsPeakPct(b) ?? 0) - (vsPeakPct(a) ?? 0) || b.amount - a.amount);
  } else if (kind === "up") {
    list = list.filter((e) => (changePct(e) ?? 0) > 0);
    list.sort((a, b) => (changePct(b) ?? 0) - (changePct(a) ?? 0));
  } else if (kind === "down") {
    list = list.filter((e) => (changePct(e) ?? 0) < 0);
    list.sort((a, b) => (changePct(a) ?? 0) - (changePct(b) ?? 0));
  } else {
    list = [...list].sort((a, b) => b.amount - a.amount);
  }
  // 같은 단지·같은 금액 중복(같은 날 여러 건)은 한 번만
  const seen = new Set<string>();
  return list.filter((e) => {
    const k = `${e.lawd}|${e.name}|${e.area100}|${e.amount}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, limit);
}

const SIDO_SHORT: Record<string, string> = { 서울특별시: "서울", 경기도: "경기", 인천광역시: "인천" };
const parts = (name: string) => name.split(/[>\s]+/).filter(Boolean);

/**
 * 시군구에 맞는 지수 시계열을 찾는다: 시군구 이름 전체 → 시(수원시 등) → 시도 → 수도권 → 전국.
 * 돌려주는 label 은 실제로 고른 지역 이름.
 */
export function matchIndex(series: IndexSeries[], region: Pick<Region, "sido" | "sgg"> | null): IndexSeries | null {
  const sido = region ? SIDO_SHORT[region.sido] ?? region.sido.slice(0, 2) : "";
  const tokens = region ? region.sgg.split(" ") : [];
  const inSido = (s: IndexSeries) => parts(s.name).includes(sido);
  const tries: ((s: IndexSeries) => boolean)[] = [];
  if (region) {
    tries.push((s) => inSido(s) && tokens.every((t) => parts(s.name).includes(t)) && parts(s.name).at(-1) === tokens.at(-1));
    if (tokens.length > 1) tries.push((s) => inSido(s) && parts(s.name).at(-1) === tokens[0]);
    tries.push((s) => parts(s.name).at(-1) === sido);
  }
  tries.push((s) => parts(s.name).at(-1) === "수도권", (s) => s.name === "전국");
  for (const f of tries) {
    const hit = series.find(f);
    if (hit) return hit;
  }
  return null;
}
