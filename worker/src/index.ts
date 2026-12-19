import { handleImjangApi } from "./imjang";
import { handleLodgeApi } from "./lodge";

export interface Env {
  DATA: R2Bucket;
  ASSETS: Fetcher;
  SITE_URL: string;
  AUTH_MODE?: "password" | "access";
  GEOCODER?: "naver" | "vworld";
  NAVER_MAP_CLIENT_ID?: string;
  NAVER_MAP_CLIENT_SECRET?: string;
  VWORLD_API_KEY?: string;
  DATA_GO_KR_SERVICE_KEY?: string;
  SITE_PASSWORD?: string;
  SESSION_SECRET?: string;
  IMJANG_ARCGIS_URL?: string;
  IMJANG_ARCGIS_REFERER?: string;
}

const APP = "/estatemap";
/** 정적 SPA 섹션: 아파트 지도, 숙박 투자 분석 */
const LODGE = "/lodgelab";
/** 재개발 임장 대시보드 */
const IMJANG = "/imjang";
const SPA_ROOTS = [APP, LODGE, IMJANG];
const COOKIE = "re_session";
const SESSION_DAYS = 7;
const enc = new TextEncoder();

async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 길이가 달라도 시간 차이로 정보가 새지 않게 비교 */
async function safeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function readCookie(req: Request, name: string): string | null {
  const m = (req.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? m[1] : null;
}

async function isAuthed(req: Request, env: Env): Promise<boolean> {
  if (env.AUTH_MODE === "access") return true;
  if (!env.SESSION_SECRET) return false;
  const v = readCookie(req, COOKIE);
  if (!v) return false;
  const [exp, sig] = v.split(".");
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  return safeEqual(sig, await hmac(env.SESSION_SECRET, exp));
}

const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

async function login(req: Request, env: Env): Promise<Response> {
  if (!env.SITE_PASSWORD || !env.SESSION_SECRET) return json({ ok: false, reason: "not_configured" }, 503);
  let password = "";
  try {
    password = String(((await req.json()) as { password?: unknown }).password ?? "");
  } catch {
    return json({ ok: false, reason: "bad_input" }, 400);
  }
  if (!(await safeEqual(password, env.SITE_PASSWORD))) return json({ ok: false, reason: "wrong_password" }, 401);
  const exp = String(Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400);
  const cookie = `${COOKIE}=${exp}.${await hmac(env.SESSION_SECRET, exp)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
  return json({ ok: true }, 200, { "set-cookie": cookie });
}

async function serveData(path: string, req: Request, env: Env): Promise<Response> {
  const key = path.replace(/^\/data\//, "");
  if (!/^(meta|regions|weekly|index)\.json$|^b\/\d{5}\.json$/.test(key)) return json({ error: "not_found" }, 404);
  const obj = await env.DATA.get(key, { onlyIf: req.headers });
  if (!obj) return json({ error: "not_found" }, 404);
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    etag: obj.httpEtag,
    // meta.json 은 매번 확인, 나머지는 ?v=버전 으로 캐시 무효화하므로 비공개 캐시 하루
    "cache-control": key === "meta.json" ? "private, no-cache" : "private, max-age=86400",
  });
  if (!("body" in obj) || !obj.body) return new Response(null, { status: 304, headers });
  return new Response(obj.body, { headers });
}

async function geocode(url: URL, env: Env): Promise<Response> {
  const q = ["sido", "sgg", "umd", "jibun"].map((k) => (url.searchParams.get(k) ?? "").trim().slice(0, 40));
  if (!q[1] || !q[3]) return json({ ok: false, reason: "bad_input" });
  const address = q.filter(Boolean).join(" ");
  try {
    if (env.GEOCODER === "vworld") {
      if (!env.VWORLD_API_KEY) return json({ ok: false, reason: "no_key" });
      const p = new URLSearchParams({ service: "address", request: "getcoord", version: "2.0", crs: "epsg:4326", format: "json", type: "PARCEL", address, key: env.VWORLD_API_KEY, domain: env.SITE_URL });
      const j = (await (await fetch(`https://api.vworld.kr/req/address?${p}`)).json()) as { response?: { status?: string; result?: { point?: { x: string; y: string } } } };
      const pt = j.response?.status === "OK" ? j.response.result?.point : undefined;
      return pt ? json({ ok: true, grade: "site", lat: Number(pt.y), lng: Number(pt.x), address }) : json({ ok: false, reason: "no_match" });
    }
    if (!env.NAVER_MAP_CLIENT_ID || !env.NAVER_MAP_CLIENT_SECRET) return json({ ok: false, reason: "no_key" });
    const res = await fetch(`https://maps.apigw.ntruss.com/map-geocode/v2/geocode?query=${encodeURIComponent(address)}`, {
      headers: { "x-ncp-apigw-api-key-id": env.NAVER_MAP_CLIENT_ID, "x-ncp-apigw-api-key": env.NAVER_MAP_CLIENT_SECRET, accept: "application/json" },
    });
    const j = (await res.json()) as { addresses?: { x: string; y: string; jibunAddress?: string }[] };
    const a = j.addresses?.[0];
    return a
      ? json({ ok: true, grade: j.addresses!.length === 1 ? "site" : "site_approx", lat: Number(a.y), lng: Number(a.x), address: a.jibunAddress || address })
      : json({ ok: false, reason: "no_match" });
  } catch {
    return json({ ok: false, reason: "upstream" });
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const full = url.pathname;

    // 숙박 분석 섹션 API: 로그인은 아파트 지도와 같은 쿠키(Path=/)를 쓴다
    if (full.startsWith(`${LODGE}/api/`)) {
      const path = full.slice(LODGE.length);
      if (path === "/api/login" && req.method === "POST") return login(req, env);
      if (path === "/api/config") return json({ authMode: env.AUTH_MODE ?? "password", authed: await isAuthed(req, env) });
      if (!(await isAuthed(req, env))) return json({ error: "unauthorized" }, 401);
      return handleLodgeApi(path, url, env);
    }

    // 임장 대시보드 API: 같은 로그인 쿠키
    if (full.startsWith(`${IMJANG}/api/`)) {
      const path = full.slice(IMJANG.length);
      if (path === "/api/login" && req.method === "POST") return login(req, env);
      if (path === "/api/config") {
        return json({ authMode: env.AUTH_MODE ?? "password", naverMapClientId: env.NAVER_MAP_CLIENT_ID ?? "", authed: await isAuthed(req, env) });
      }
      if (!(await isAuthed(req, env))) return json({ error: "unauthorized" }, 401);
      return handleImjangApi(path, req, url, env);
    }

    // 앱 바깥 경로: 정적 파일(루트 화면 등)만
    if (full !== "/health" && !full.startsWith(`${APP}/api/`) && !full.startsWith(`${APP}/data/`)) {
      const spa = SPA_ROOTS.find((root) => full === root || full.startsWith(`${root}/`));
      if (spa) {
        // 파일이 없는 /estatemap/*, /lodgelab/*, /imjang/* 경로는 각 앱의 index.html 로 (SPA)
        const res = await env.ASSETS.fetch(req);
        if (res.status !== 404) return res;
        return env.ASSETS.fetch(new Request(new URL(`${spa}/`, url), req));
      }
      return env.ASSETS.fetch(req);
    }
    const path = full.startsWith(APP) ? full.slice(APP.length) : full;

    if (path === "/health") {
      const meta = await env.DATA.head("meta.json");
      return json({ ok: true, meta: meta ? meta.uploaded : null });
    }
    if (path === "/api/login" && req.method === "POST") return login(req, env);
    if (path === "/api/logout" && req.method === "POST") {
      return json({ ok: true }, 200, { "set-cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
    }
    if (path === "/api/config") {
      return json({ authMode: env.AUTH_MODE ?? "password", naverMapClientId: env.NAVER_MAP_CLIENT_ID ?? "", authed: await isAuthed(req, env) });
    }
    if (path.startsWith("/data/") || path.startsWith("/api/")) {
      if (!(await isAuthed(req, env))) return json({ error: "unauthorized" }, 401);
      if (path.startsWith("/data/")) return serveData(path, req, env);
      if (path === "/api/geocode") return geocode(url, env);
      return json({ error: "not_found" }, 404);
    }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
