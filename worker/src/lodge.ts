// /lodgelab/api/* : 주소 하나로 판정에 필요한 공공 자료를 모아 돌려준다.
// VWorld(검색·연속지적도·토지이용계획·토지특성) + 건축HUB 건축물대장 표제부. 결과는 R2 에 30일 캐시.
import { pnuToBldKey, type ParcelFacts } from "../../src/lib/lodge/hostel";
import { parseBldTitle, parseLandCharacteristics, parseLandUse, parseVworldCadastral, parseVworldSearch, sidoOf } from "../../src/lib/lodge/sources";

export interface LodgeEnv {
  DATA: R2Bucket;
  SITE_URL: string;
  VWORLD_API_KEY?: string;
  DATA_GO_KR_SERVICE_KEY?: string;
}

const CACHE_DAYS = 30;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`upstream ${res.status}`);
  return res.json();
}

export type ParcelPayload = Omit<ParcelFacts, "manual" | "today"> & {
  lat: number;
  lng: number;
  ring?: [number, number][];
  fetchedAt: string;
  missing: string[]; // 못 받은 자료
};

async function locate(q: string, env: LodgeEnv): Promise<{ pnu: string; address: string; lat: number; lng: number; ring?: [number, number][] } | null> {
  const key = env.VWORLD_API_KEY!;
  const base = { service: "search", request: "search", version: "2.0", crs: "EPSG:4326", size: "1", page: "1", query: q, type: "address", format: "json", key, domain: env.SITE_URL };
  let hit = parseVworldSearch(await getJson(`https://api.vworld.kr/req/search?${new URLSearchParams({ ...base, category: "parcel" })}`));
  if (!hit) hit = parseVworldSearch(await getJson(`https://api.vworld.kr/req/search?${new URLSearchParams({ ...base, category: "road" })}`));
  if (!hit) return null;
  // 좌표가 든 필지를 연속지적도에서 찾아 PNU·외곽선을 확정
  const cad = parseVworldCadastral(
    await getJson(
      `https://api.vworld.kr/req/data?${new URLSearchParams({ service: "data", request: "GetFeature", data: "LP_PA_CBND_BUBUN", key, domain: env.SITE_URL, format: "json", crs: "EPSG:4326", size: "1", geomFilter: `POINT(${hit.lng} ${hit.lat})` })}`,
    ).catch(() => null),
  );
  const pnu = hit.pnu ?? cad?.pnu;
  if (!pnu) return null;
  return { pnu, address: cad?.address || hit.address, lat: hit.lat, lng: hit.lng, ring: cad?.pnu === pnu ? cad.ring : undefined };
}

async function collect(q: string, env: LodgeEnv): Promise<ParcelPayload | null> {
  const loc = await locate(q, env);
  if (!loc) return null;
  const cacheKey = `lodge/parcel/${loc.pnu}.json`;
  const cached = await env.DATA.get(cacheKey);
  if (cached) {
    const p = (await cached.json()) as ParcelPayload;
    if (Date.now() - Date.parse(p.fetchedAt) < CACHE_DAYS * 86400_000 && p.missing.length === 0) return p;
  }

  const key = env.VWORLD_API_KEY!;
  const ned = (path: string, extra: Record<string, string> = {}) =>
    getJson(`https://api.vworld.kr/ned/data/${path}?${new URLSearchParams({ pnu: loc.pnu, key, domain: env.SITE_URL, format: "json", numOfRows: "100", pageNo: "1", ...extra })}`);
  const bk = pnuToBldKey(loc.pnu)!;
  const bld = env.DATA_GO_KR_SERVICE_KEY
    ? getJson(
        `https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo?serviceKey=${encodeURIComponent(env.DATA_GO_KR_SERVICE_KEY)}&${new URLSearchParams({ ...bk, _type: "json", numOfRows: "50", pageNo: "1" })}`,
      )
    : Promise.reject(new Error("no_key"));

  const [use, chr, title] = await Promise.allSettled([ned("getLandUseAttr"), ned("getLandCharacteristics"), bld]);
  const missing: string[] = [];
  const zones = use.status === "fulfilled" ? parseLandUse(use.value) : (missing.push("토지이용계획"), []);
  const land = chr.status === "fulfilled" ? parseLandCharacteristics(chr.value) : (missing.push("토지특성"), {});
  const b = title.status === "fulfilled" ? parseBldTitle(title.value) : (missing.push("건축물대장"), null);
  if (!zones.length && use.status === "fulfilled") missing.push("토지이용계획(빈 응답)");

  const payload: ParcelPayload = {
    address: loc.address,
    pnu: loc.pnu,
    sido: sidoOf(loc.address),
    zones,
    roadSide: land.roadSide,
    landArea: land.landArea,
    officialPrice: land.officialPrice,
    building: b ? { name: b.name, mainUse: b.mainUse, totalArea: b.totalArea, useAprDay: b.useAprDay, height: b.height, floorsUp: b.floorsUp, floorsDown: b.floorsDown, parking: b.parking } : undefined,
    lat: loc.lat,
    lng: loc.lng,
    ring: loc.ring,
    fetchedAt: new Date().toISOString(),
    missing,
  };
  await env.DATA.put(cacheKey, JSON.stringify(payload), { httpMetadata: { contentType: "application/json" } });
  return payload;
}

/** path 는 /lodgelab 을 뗀 나머지 (/api/...) — 인증은 호출 쪽에서 끝낸 상태 */
export async function handleLodgeApi(path: string, url: URL, env: LodgeEnv): Promise<Response> {
  if (path === "/api/parcel") {
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
    if (q.length < 4) return json({ ok: false, reason: "bad_input" }, 400);
    if (!env.VWORLD_API_KEY) return json({ ok: false, reason: "no_key", need: "VWORLD_API_KEY" }, 503);
    try {
      const p = await collect(q, env);
      return p ? json({ ok: true, parcel: p }) : json({ ok: false, reason: "no_match" }, 404);
    } catch {
      return json({ ok: false, reason: "upstream" }, 502);
    }
  }
  return json({ error: "not_found" }, 404);
}
