import { fetchRetry, sleep } from "./http";

export interface GeoResult {
  lat: number;
  lng: number;
  /** exact = 지번까지 일치, approx = 근사 */
  grade: "exact" | "approx";
}

export type Geocoder = (address: string) => Promise<GeoResult | null>;

/** 네이버 클라우드 Maps Geocoding (서버 전용: Client Secret 필요) */
export function naverGeocoder(clientId: string, clientSecret: string): Geocoder {
  return async (address) => {
    const res = await fetchRetry(
      `https://maps.apigw.ntruss.com/map-geocode/v2/geocode?query=${encodeURIComponent(address)}`,
      { headers: { "x-ncp-apigw-api-key-id": clientId, "x-ncp-apigw-api-key": clientSecret, accept: "application/json" } },
    );
    if (!res.ok) throw new Error(`naver geocode HTTP ${res.status}`);
    const j = (await res.json()) as { status?: string; addresses?: { x: string; y: string; jibunAddress?: string }[] };
    const a = j.addresses?.[0];
    if (!a) return null;
    return { lat: Number(a.y), lng: Number(a.x), grade: j.addresses!.length === 1 ? "exact" : "approx" };
  };
}

/** 브이월드 주소 → 좌표 (지번 PARCEL 우선, 실패하면 도로명) */
export function vworldGeocoder(key: string, domain: string): Geocoder {
  return async (address) => {
    for (const type of ["PARCEL", "ROAD"] as const) {
      const q = new URLSearchParams({
        service: "address", request: "getcoord", version: "2.0", crs: "epsg:4326",
        format: "json", type, address, key, domain,
      });
      const res = await fetchRetry(`https://api.vworld.kr/req/address?${q}`);
      if (!res.ok) throw new Error(`vworld HTTP ${res.status}`);
      const j = (await res.json()) as { response?: { status?: string; result?: { point?: { x: string; y: string } } } };
      const p = j.response?.status === "OK" ? j.response.result?.point : undefined;
      if (p) return { lat: Number(p.y), lng: Number(p.x), grade: type === "PARCEL" ? "exact" : "approx" };
    }
    return null;
  };
}

/** 캐시(주소 → 결과)를 먼저 보고, 없을 때만 호출. 실패(null)도 캐시해 매일 다시 부르지 않는다. */
export function cached(geocoder: Geocoder, cache: Record<string, [number, number, string] | null>, delayMs = 60): Geocoder {
  return async (address) => {
    if (address in cache) {
      const c = cache[address];
      return c ? { lat: c[0], lng: c[1], grade: c[2] as GeoResult["grade"] } : null;
    }
    await sleep(delayMs);
    let r: GeoResult | null = null;
    try {
      r = await geocoder(address);
    } catch {
      return null; // 일시 오류는 캐시하지 않음
    }
    cache[address] = r ? [r.lat, r.lng, r.grade] : null;
    return r;
  };
}

export function pickGeocoder(env: NodeJS.ProcessEnv): Geocoder | null {
  const which = (env.GEOCODER ?? "").toLowerCase();
  const naver = env.NEXT_PUBLIC_NAVER_MAP_CLIENT_ID && env.NAVER_MAP_CLIENT_SECRET
    ? naverGeocoder(env.NEXT_PUBLIC_NAVER_MAP_CLIENT_ID, env.NAVER_MAP_CLIENT_SECRET) : null;
  const vworld = env.VWORLD_API_KEY ? vworldGeocoder(env.VWORLD_API_KEY, env.VWORLD_DOMAIN ?? "") : null;
  if (which === "vworld") return vworld;
  if (which === "naver") return naver;
  return naver ?? vworld;
}
