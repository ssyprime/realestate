// /lodgelab/api/* : 주소 하나로 판정에 필요한 공공 자료를 모아 돌려준다.
// VWorld(검색·연속지적도·토지이용계획·토지특성) + 건축HUB 건축물대장 표제부. 결과는 R2 에 30일 캐시.
import { pnuToBldKey, type ParcelFacts } from "../../src/lib/lodge/hostel";
import { parseBldTitle, parseLandCharacteristics, parseNaverGeocode, parseNaverReverse, parseLandUse, parseVworldCadastral, parseVworldSearch, sidoOf } from "../../src/lib/lodge/sources";

export interface LodgeEnv {
  DATA: R2Bucket;
  SITE_URL: string;
  VWORLD_API_KEY?: string;
  DATA_GO_KR_SERVICE_KEY?: string;
  NAVER_MAP_CLIENT_ID?: string;
  NAVER_MAP_CLIENT_SECRET?: string;
}

const CACHE_DAYS = 30;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

const redact = (t: string) => t.replace(/(serviceKey|key)=[^&\s"]+/gi, "$1=***");

/** 실패하면 어느 API 에서 왜 막혔는지 담아 던진다 (키 값은 가림) */
async function getJson(label: string, url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status} ${redact(text.slice(0, 160))}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label}: JSON 아님 ${redact(text.slice(0, 160))}`);
  }
}

/** VWorld 는 실패해도 HTTP 200 에 status=ERROR 로 답한다 */
function vworldError(j: unknown): string | null {
  const r = (j as { response?: { status?: string; error?: { code?: string; text?: string } } })?.response;
  return r?.status === "ERROR" ? `${r.error?.code ?? ""} ${r.error?.text ?? ""}`.trim() : null;
}

export type ParcelPayload = Omit<ParcelFacts, "manual" | "today"> & {
  lat: number;
  lng: number;
  ring?: [number, number][];
  fetchedAt: string;
  missing: string[]; // 못 받은 자료
};

type Located = { pnu: string; address: string; lat: number; lng: number; ring?: [number, number][] };

async function locateVworld(q: string, env: LodgeEnv): Promise<Located | null> {
  const key = env.VWORLD_API_KEY!.trim();
  const base = { service: "search", request: "search", version: "2.0", crs: "EPSG:4326", size: "1", page: "1", query: q, type: "address", format: "json", key, domain: env.SITE_URL };
  const search = async (category: string) => {
    const j = await getJson("VWorld 검색", `https://api.vworld.kr/req/search?${new URLSearchParams({ ...base, category })}`);
    const err = vworldError(j);
    if (err) throw new Error(`VWorld 검색: ${err}`);
    return parseVworldSearch(j);
  };
  let hit = await search("parcel");
  if (!hit) hit = await search("road");
  if (!hit) return null;
  // 좌표가 든 필지를 연속지적도에서 찾아 PNU·외곽선을 확정
  const cad = parseVworldCadastral(
    await getJson(
      "VWorld 연속지적도",
      `https://api.vworld.kr/req/data?${new URLSearchParams({ service: "data", request: "GetFeature", data: "LP_PA_CBND_BUBUN", key, domain: env.SITE_URL, format: "json", crs: "EPSG:4326", size: "1", geomFilter: `POINT(${hit.lng} ${hit.lat})` })}`,
    ).catch(() => null),
  );
  const pnu = hit.pnu ?? cad?.pnu;
  if (!pnu) return null;
  return { pnu, address: cad?.address || hit.address, lat: hit.lat, lng: hit.lng, ring: cad?.pnu === pnu ? cad.ring : undefined };
}

/** VWorld 가 막혔을 때: 네이버 좌표 → 역지오코딩의 법정동코드·지번으로 PNU */
async function locateNaver(q: string, env: LodgeEnv): Promise<Located | null> {
  const headers = { "x-ncp-apigw-api-key-id": env.NAVER_MAP_CLIENT_ID!, "x-ncp-apigw-api-key": env.NAVER_MAP_CLIENT_SECRET!.trim(), accept: "application/json" };
  const g = await fetch(`https://maps.apigw.ntruss.com/map-geocode/v2/geocode?query=${encodeURIComponent(q)}`, { headers });
  if (!g.ok) throw new Error(`네이버 지오코딩: HTTP ${g.status}`);
  const pt = parseNaverGeocode(await g.json());
  if (!pt) return null;
  const r = await fetch(`https://maps.apigw.ntruss.com/map-reversegeocode/v2/gc?coords=${pt.lng},${pt.lat}&orders=addr&output=json`, { headers });
  if (!r.ok) throw new Error(`네이버 역지오코딩: HTTP ${r.status}`);
  const rev = parseNaverReverse(await r.json());
  return rev ? { pnu: rev.pnu, address: pt.address || rev.address, lat: pt.lat, lng: pt.lng } : null;
}

async function locate(q: string, env: LodgeEnv): Promise<{ loc: Located | null; vworldDown?: string }> {
  let vworldDown: string | undefined;
  if (env.VWORLD_API_KEY) {
    try {
      const loc = await locateVworld(q, env);
      if (loc) return { loc };
    } catch (e) {
      vworldDown = e instanceof Error ? e.message : String(e);
    }
  } else vworldDown = "VWorld 키 없음";
  if (env.NAVER_MAP_CLIENT_ID && env.NAVER_MAP_CLIENT_SECRET) return { loc: await locateNaver(q, env), vworldDown };
  if (vworldDown) throw new Error(vworldDown);
  return { loc: null };
}

async function collect(q: string, env: LodgeEnv): Promise<ParcelPayload | null> {
  const { loc, vworldDown } = await locate(q, env);
  if (!loc) return null;
  const cacheKey = `lodge/parcel/${loc.pnu}.json`;
  const cached = await env.DATA.get(cacheKey);
  if (cached) {
    const p = (await cached.json()) as ParcelPayload;
    if (Date.now() - Date.parse(p.fetchedAt) < CACHE_DAYS * 86400_000 && p.missing.length === 0) return p;
  }

  const key = env.VWORLD_API_KEY!.trim();
  const ned = (path: string, extra: Record<string, string> = {}) =>
    getJson(`VWorld ${path}`, `https://api.vworld.kr/ned/data/${path}?${new URLSearchParams({ pnu: loc.pnu, key, domain: env.SITE_URL, format: "json", numOfRows: "100", pageNo: "1", ...extra })}`);
  const bk = pnuToBldKey(loc.pnu)!;
  const bld = env.DATA_GO_KR_SERVICE_KEY
    ? getJson(
        "건축HUB 건축물대장",
        `https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo?serviceKey=${encodeURIComponent(env.DATA_GO_KR_SERVICE_KEY.trim())}&${new URLSearchParams({ ...bk, _type: "json", numOfRows: "50", pageNo: "1" })}`,
      )
    : Promise.reject(new Error("no_key"));

  const skip = (label: string) => Promise.reject(new Error(`${label} 건너뜀 — ${vworldDown}`));
  const [use, chr, title] = await Promise.allSettled([
    vworldDown ? skip("VWorld") : ned("getLandUseAttr"),
    vworldDown ? skip("VWorld") : ned("getLandCharacteristics"),
    bld,
  ]);
  const missing: string[] = [];
  const why = (r: PromiseRejectedResult) => (r.reason instanceof Error ? r.reason.message : String(r.reason));
  const zones = use.status === "fulfilled" ? parseLandUse(use.value) : (missing.push(`토지이용계획 (${why(use)})`), []);
  const land = chr.status === "fulfilled" ? parseLandCharacteristics(chr.value) : (missing.push(`토지특성 (${why(chr)})`), {});
  const b = title.status === "fulfilled" ? parseBldTitle(title.value) : (missing.push(`건축물대장 (${why(title)})`), null);
  if (!zones.length && use.status === "fulfilled") missing.push("토지이용계획(빈 응답)");

  const payload: ParcelPayload = {
    address: loc.address,
    pnu: loc.pnu,
    sido: sidoOf(loc.address),
    zones,
    zonesUnknown: zones.length === 0,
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
    if (!env.VWORLD_API_KEY && !env.NAVER_MAP_CLIENT_SECRET) return json({ ok: false, reason: "no_key", need: "VWORLD_API_KEY" }, 503);
    try {
      const p = await collect(q, env);
      return p ? json({ ok: true, parcel: p }) : json({ ok: false, reason: "no_match" }, 404);
    } catch (e) {
      return json({ ok: false, reason: "upstream", detail: e instanceof Error ? e.message : String(e) }, 502);
    }
  }
  return json({ error: "not_found" }, 404);
}
