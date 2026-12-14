import { distanceKm } from "../src/lib/calc";
import type { Bundle, Complex, GeoGrade, Offering, Region, RentTuple, TradeTuple } from "../src/lib/types";
import type { RawOffering } from "./applyhome";
import type { Geocoder } from "./geocode";
import type { RawRent, RawTrade } from "./molit";
import type { TargetRegion } from "./regions";

/** 단지 식별 키: 단지 일련번호(aptSeq)가 있으면 그것, 없으면 동+지번+이름 */
const complexKey = (t: RawTrade) => t.aptSeq || `${t.umdNm}|${t.jibun}|${t.aptNm}`;

/** 공고 주소에서 시군구 뒤 읍면동 이름을 뽑는다 ("서울특별시 성북구 장위동 25-55번지 일대" → 장위동) */
export function umdFromAddress(address: string, sgg: string): string {
  const after = address.split(sgg)[1] ?? address;
  const m = after.match(/([가-힣0-9]+(?:동|가|읍|면|리))(?=\s|$|\d)/);
  return m ? m[1] : "";
}

const norm = (s: string) => s.replace(/\s+/g, "").replace(/아파트$/, "");

/**
 * 전월세 거래를 매매 단지 번호에 붙인다. 전월세 API 에 단지 일련번호가 없을 수 있어
 * aptSeq → 동+지번+이름 → 동+지번(그 지번에 단지가 하나뿐일 때) 순서로 찾는다. 못 찾은 거래는 버린다.
 */
export function matchRents(complexes: Complex[], index: Map<string, number>, raw: RawRent[]): RentTuple[] {
  const byJibunName = new Map<string, number>();
  const byJibun = new Map<string, number | -1>();
  complexes.forEach((c, i) => {
    byJibunName.set(`${c.umd}|${c.jibun}|${norm(c.name)}`, i);
    const k = `${c.umd}|${c.jibun}`;
    byJibun.set(k, byJibun.has(k) ? -1 : i);
  });
  const out: RentTuple[] = [];
  for (const r of raw) {
    let i = r.aptSeq ? index.get(r.aptSeq) : undefined;
    if (i === undefined) i = byJibunName.get(`${r.umdNm}|${r.jibun}|${norm(r.aptNm)}`);
    if (i === undefined) {
      const j = byJibun.get(`${r.umdNm}|${r.jibun}`);
      if (j !== undefined && j >= 0) i = j;
    }
    if (i === undefined) continue;
    out.push([i, r.ymd, r.area100, r.floor, r.deposit, r.monthly, r.renew ? 1 : 0]);
  }
  out.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return out;
}

export async function buildBundle(
  region: TargetRegion,
  raw: RawTrade[],
  offerings: RawOffering[],
  geocode: Geocoder | null,
  asof: string,
  generatedAt: string,
  rawRents: RawRent[] = [],
): Promise<Bundle> {
  const index = new Map<string, number>();
  const complexes: Complex[] = [];
  const trades: TradeTuple[] = [];
  for (const t of raw) {
    const key = complexKey(t);
    let i = index.get(key);
    if (i === undefined) {
      i = complexes.length;
      index.set(key, i);
      complexes.push({ name: t.aptNm, umd: t.umdNm, jibun: t.jibun, buildYear: t.buildYear, lat: null, lng: null, geo: "failed" });
    }
    trades.push([i, t.ymd, t.area100, t.floor, t.amount]);
  }
  trades.sort((a, b) => a[1] - b[1] || a[0] - b[0]);

  const rents = matchRents(complexes, index, rawRents);

  const prefix = `${region.sido} ${region.sgg}`;
  if (geocode) {
    for (const c of complexes) {
      const r = c.jibun ? await geocode(`${prefix} ${c.umd} ${c.jibun}`) : null;
      if (r) Object.assign(c, { lat: r.lat, lng: r.lng, geo: r.grade satisfies GeoGrade });
    }
  }

  // 동 중심 = 그 동 단지 좌표 평균
  const sums = new Map<string, [number, number, number]>();
  for (const c of complexes) {
    if (c.lat === null || c.lng === null) continue;
    const s = sums.get(c.umd) ?? [0, 0, 0];
    sums.set(c.umd, [s[0] + c.lat, s[1] + c.lng, s[2] + 1]);
  }
  const umdGeo: Record<string, [number, number]> = {};
  for (const [umd, [a, b, n]] of sums) umdGeo[umd] = [+(a / n).toFixed(5), +(b / n).toFixed(5)];

  const offs: Offering[] = [];
  for (const o of offerings) {
    if (!o.address.includes(region.sgg.split(" ").pop()!)) continue;
    const umd = umdFromAddress(o.address, region.sgg.split(" ").pop()!);
    let lat: number | null = null, lng: number | null = null, geo: GeoGrade = "failed";
    const r = geocode ? await geocode(o.address.replace(/\s*일대$/, "").replace(/번지/g, "")) : null;
    if (r) [lat, lng, geo] = [r.lat, r.lng, r.grade];
    else if (umdGeo[umd]) [lat, lng, geo] = [umdGeo[umd][0], umdGeo[umd][1], "approx"];
    offs.push({
      noticeNo: o.pblancNo || o.houseManageNo, name: o.name, noticeDate: o.noticeDate, address: o.address, umd,
      totalUnits: o.totalUnits, moveIn: o.moveIn, builder: o.builder, lat, lng, geo, models: o.models,
    });
  }

  const dates = trades.map((t) => t[1]);
  const fmt = (n: number) => `${String(n).slice(0, 4)}-${String(n).slice(4, 6)}-${String(n).slice(6, 8)}`;
  return {
    v: 1,
    meta: {
      lawd: region.lawd, sido: region.sido, sgg: region.sgg, asof, generatedAt,
      tradeMin: dates.length ? fmt(dates[0]) : null,
      tradeMax: dates.length ? fmt(dates[dates.length - 1]) : null,
    },
    complexes, trades, ...(rawRents.length ? { rents } : {}), offerings: offs, umdGeo,
  };
}

export function regionEntry(region: TargetRegion, b: Bundle | null): Region {
  const pts = (b?.complexes ?? []).filter((c) => c.lat !== null && c.lng !== null) as (Complex & { lat: number; lng: number })[];
  const umds = [...new Set((b?.complexes ?? []).map((c) => c.umd).filter(Boolean))].sort((a, b2) => a.localeCompare(b2, "ko"));
  if (!pts.length) return { lawd: region.lawd, sido: region.sido, sgg: region.sgg, umds, c: null, r: 0, hasBundle: !!b?.trades.length };
  const lat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
  const lng = pts.reduce((s, p) => s + p.lng, 0) / pts.length;
  const r = Math.max(...pts.map((p) => distanceKm(lat, lng, p.lat, p.lng)));
  return { lawd: region.lawd, sido: region.sido, sgg: region.sgg, umds, c: [+lat.toFixed(5), +lng.toFixed(5)], r: +r.toFixed(1), hasBundle: !!b?.trades.length };
}
