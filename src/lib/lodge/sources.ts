// 공공 API 응답 → 판정 입력(ParcelFacts) 변환. Worker 가 쓰고 테스트는 응답 모양으로 검증한다.
import type { Building } from "./hostel";

type Obj = Record<string, unknown>;
const arr = (x: unknown): Obj[] => (Array.isArray(x) ? (x as Obj[]) : x && typeof x === "object" ? [x as Obj] : []);
const num = (x: unknown): number | undefined => {
  const n = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const str = (x: unknown) => (typeof x === "string" ? x.trim() : x == null ? "" : String(x));

/** VWorld 검색 API (type=address) → 첫 결과의 좌표와 (parcel 이면) PNU */
export function parseVworldSearch(j: unknown): { pnu?: string; address: string; lng: number; lat: number } | null {
  const r = (j as { response?: { status?: string; result?: { items?: unknown } } })?.response;
  if (r?.status !== "OK") return null;
  const it = arr(r.result?.items)[0];
  if (!it) return null;
  const pt = it.point as Obj | undefined;
  const addr = (it.address as Obj | undefined) ?? {};
  const lng = num(pt?.x), lat = num(pt?.y);
  if (lng === undefined || lat === undefined) return null;
  const id = str(it.id);
  return { pnu: /^\d{19}$/.test(id) ? id : undefined, address: str(addr.parcel) || str(addr.road) || str(it.title), lng, lat };
}

/** VWorld 데이터 API 연속지적도(LP_PA_CBND_BUBUN) → PNU, 지번 주소, 필지 외곽선 */
export function parseVworldCadastral(j: unknown): { pnu: string; address: string; ring?: [number, number][] } | null {
  const r = (j as { response?: { status?: string; result?: { featureCollection?: { features?: unknown } } } })?.response;
  if (r?.status !== "OK") return null;
  const f = arr(r.result?.featureCollection?.features)[0];
  if (!f) return null;
  const props = (f.properties as Obj) ?? {};
  const pnu = str(props.pnu);
  if (!/^\d{19}$/.test(pnu)) return null;
  const geom = f.geometry as { type?: string; coordinates?: unknown } | undefined;
  let ring: [number, number][] | undefined;
  const c = geom?.coordinates as unknown[] | undefined;
  if (geom?.type === "MultiPolygon" && Array.isArray(c?.[0])) ring = (c![0] as unknown[][])[0] as [number, number][];
  else if (geom?.type === "Polygon" && Array.isArray(c)) ring = c[0] as [number, number][];
  return { pnu, address: str(props.addr), ring };
}

/** VWorld 토지이용계획속성 (getLandUseAttr) → 지역·지구 이름 (접합은 빼고 포함·저촉만) */
export function parseLandUse(j: unknown): string[] {
  const fields = arr((j as { landUses?: { field?: unknown } })?.landUses?.field);
  const out = new Set<string>();
  for (const f of fields) {
    const name = str(f.prposAreaDstrcCodeNm);
    const how = str(f.cnflcAtNm);
    if (name && how !== "접합") out.add(name);
  }
  return [...out];
}

/** VWorld 토지특성 (getLandCharacteristics) → 최신 연도의 도로접면, 면적, 공시지가 */
export function parseLandCharacteristics(j: unknown): { roadSide?: string; landArea?: number; officialPrice?: number; year?: string } {
  const fields = arr((j as { landCharacteristicss?: { field?: unknown } })?.landCharacteristicss?.field);
  if (!fields.length) return {};
  const f = [...fields].sort((a, b) => str(b.stdrYear).localeCompare(str(a.stdrYear)))[0];
  return { roadSide: str(f.roadSideCodeNm) || undefined, landArea: num(f.lndpclAr), officialPrice: num(f.pblntfPclnd), year: str(f.stdrYear) || undefined };
}

/** 건축HUB 건축물대장 표제부 (getBrTitleInfo) → 주건축물(가장 큰 연면적) */
export function parseBldTitle(j: unknown): (Building & { count: number }) | null {
  const items = arr((j as { response?: { body?: { items?: { item?: unknown } } } })?.response?.body?.items?.item);
  if (!items.length) return null;
  const main = items.filter((x) => str(x.mainAtchGbCdNm) !== "부속건축물");
  const pick = (main.length ? main : items).sort((a, b) => (num(b.totArea) ?? 0) - (num(a.totArea) ?? 0))[0];
  const parking = ["indrAutoUtcnt", "oudrAutoUtcnt", "indrMechUtcnt", "oudrMechUtcnt"].map((k) => num(pick[k]) ?? 0).reduce((a, b) => a + b, 0);
  const height = num(pick.heit);
  return {
    name: str(pick.bldNm) || undefined,
    mainUse: str(pick.mainPurpsCdNm),
    totalArea: num(pick.totArea) ?? 0,
    useAprDay: /^\d{8}$/.test(str(pick.useAprDay)) ? str(pick.useAprDay) : undefined,
    height: height && height > 0 ? height : undefined,
    floorsUp: num(pick.grndFlrCnt),
    floorsDown: num(pick.ugrndFlrCnt),
    parking,
    count: items.length,
  };
}

const SIDO: Record<string, string> = {
  서울: "서울특별시", 부산: "부산광역시", 대구: "대구광역시", 인천: "인천광역시", 광주: "광주광역시", 대전: "대전광역시", 울산: "울산광역시",
  세종: "세종특별자치시", 경기: "경기도", 강원: "강원특별자치도", 충북: "충청북도", 충남: "충청남도", 전북: "전북특별자치도", 전남: "전라남도",
  경북: "경상북도", 경남: "경상남도", 제주: "제주특별자치도",
};

/** 주소 첫 단어 → 시도 정식 명칭 */
export function sidoOf(address: string): string | undefined {
  const first = address.trim().split(/\s+/)[0] ?? "";
  for (const [short, full] of Object.entries(SIDO)) if (first === full || first.startsWith(short)) return full;
  return undefined;
}

/** 네이버 지오코딩 → 첫 결과 좌표 */
export function parseNaverGeocode(j: unknown): { lng: number; lat: number; address: string } | null {
  const a = arr((j as { addresses?: unknown })?.addresses)[0];
  if (!a) return null;
  const lng = num(a.x), lat = num(a.y);
  if (lng === undefined || lat === undefined) return null;
  return { lng, lat, address: str(a.jibunAddress) || str(a.roadAddress) };
}

/** 네이버 역지오코딩(orders=addr) → 법정동코드 + 지번으로 PNU 조립 */
export function parseNaverReverse(j: unknown): { pnu: string; address: string } | null {
  const r = arr((j as { results?: unknown })?.results).find((x) => str(x.name) === "addr");
  if (!r) return null;
  const code = str((r.code as Obj | undefined)?.id);
  const land = (r.land as Obj | undefined) ?? {};
  const n1 = str(land.number1), n2 = str(land.number2) || "0";
  if (!/^\d{10}$/.test(code) || !/^\d{1,4}$/.test(n1) || !/^\d{1,4}$/.test(n2)) return null;
  const mountain = str(land.type) === "2";
  const region = (r.region as Obj | undefined) ?? {};
  const names = ["area1", "area2", "area3", "area4"].map((k) => str((region[k] as Obj | undefined)?.name)).filter(Boolean);
  const address = `${names.join(" ")} ${mountain ? "산" : ""}${Number(n1)}${Number(n2) ? `-${Number(n2)}` : ""}`.trim();
  return { pnu: `${code}${mountain ? "2" : "1"}${n1.padStart(4, "0")}${n2.padStart(4, "0")}`, address };
}
