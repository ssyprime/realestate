// /imjang/api/* : 서울 정비구역 지도, 실거래 4종·전월세, 임장 기록 저장
import { XMLParser } from "fast-xml-parser";
import { SEOUL_GU, STAGE_NAMES, toDistricts, type District } from "../../src/lib/imjang/districts";
import { parsePage, tradeUrl, type Deal, type DealMode, type HouseType } from "../../src/lib/imjang/trades";

export interface ImjangEnv {
  DATA: R2Bucket;
  DATA_GO_KR_SERVICE_KEY?: string;
  /** 서울 정비구역 ArcGIS 레이어 query 주소 (…/MapServer/N/query) */
  IMJANG_ARCGIS_URL?: string;
  IMJANG_ARCGIS_REFERER?: string;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const redact = (t: string) => t.replace(/(serviceKey|key)=[^&\s"]+/gi, "$1=***");

const DISTRICTS_KEY = "imjang/districts.json";
const DISTRICTS_TTL_DAYS = 7;
const NOTES = "imjang/notes/";
const NOTES_INDEX = "imjang/notes-index.json";

// ---------- 정비구역 ----------

async function arcgisQuery(env: ImjangEnv, params: Record<string, string>): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const url = `${env.IMJANG_ARCGIS_URL}?${new URLSearchParams({ f: "json", ...params })}`;
  const headers: Record<string, string> = { accept: "application/json" };
  if (env.IMJANG_ARCGIS_REFERER) headers.referer = env.IMJANG_ARCGIS_REFERER;
  const res = await fetch(url, { headers });
  const text = await res.text();
  if (!res.ok) throw new Error(`ArcGIS HTTP ${res.status} ${text.slice(0, 120)}`);
  const j = JSON.parse(text);
  if (j.error) throw new Error(`ArcGIS error (${j.error.code}): ${j.error.message}`);
  return j;
}

async function fetchAllDistricts(env: ImjangEnv): Promise<District[]> {
  const features: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  // 페이징이 안 되는 레이어라 자치구별로 한 번씩 (구당 최대 약 200건)
  for (let i = 0; i < SEOUL_GU.length; i += 5) {
    const chunk = await Promise.all(
      SEOUL_GU.slice(i, i + 5).map(async ([code]) => {
        const j = await arcgisQuery(env, { where: `SIGNGU_SE='${code}'`, outFields: "*", outSR: "4326", returnGeometry: "true" });
        return (j.features ?? []) as unknown[];
      }),
    );
    for (const c of chunk) features.push(...c);
  }
  return toDistricts(features, STAGE_NAMES);
}

async function districts(url: URL, env: ImjangEnv): Promise<Response> {
  const obj = await env.DATA.get(DISTRICTS_KEY);
  const meta = obj?.customMetadata ?? {};
  const fresh = meta.fetchedAt && Date.now() - Date.parse(meta.fetchedAt) < DISTRICTS_TTL_DAYS * 86400_000;
  // 원본이 막혀 실패했으면 6시간은 다시 시도하지 않고 있는 파일을 준다
  const coolingDown = meta.failedAt && Date.now() - Date.parse(meta.failedAt) < 6 * 3600_000;
  const force = url.searchParams.get("refresh") === "1";
  const serve = (o: R2ObjectBody) =>
    new Response(o.body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, max-age=3600" } });
  if (obj && (fresh || coolingDown) && !force) return serve(obj);
  if (!env.IMJANG_ARCGIS_URL) {
    if (obj) return serve(obj);
    return json({ ok: false, reason: "no_source", detail: "IMJANG_ARCGIS_URL 이 설정되지 않았습니다" }, 503);
  }
  try {
    const list = await fetchAllDistricts(env);
    if (!list.length) throw new Error("구역이 0건입니다");
    const now = new Date().toISOString();
    const body = JSON.stringify({ ok: true, fetchedAt: now, districts: list });
    await env.DATA.put(DISTRICTS_KEY, body, { httpMetadata: { contentType: "application/json" }, customMetadata: { fetchedAt: now } });
    return new Response(body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    if (!obj) return json({ ok: false, reason: "upstream", detail }, 502);
    const old = await obj.text();
    await env.DATA.put(DISTRICTS_KEY, old, {
      httpMetadata: { contentType: "application/json" },
      customMetadata: { ...meta, failedAt: new Date().toISOString(), failure: detail.slice(0, 200) },
    });
    return json({ ...(JSON.parse(old) as Record<string, unknown>), stale: true, detail });
  }
}

// ---------- 실거래 ----------

const TYPES: HouseType[] = ["apt", "rh", "sh", "offi"];
const parser = new XMLParser({ parseTagValue: false, trimValues: true });

function thisYm(): string {
  const d = new Date(Date.now() + 9 * 3600_000); // KST
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
function prevYm(ym: string): string {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(4));
  return m === 1 ? `${y - 1}12` : `${y}${String(m - 1).padStart(2, "0")}`;
}

async function trades(url: URL, env: ImjangEnv): Promise<Response> {
  const lawd = url.searchParams.get("lawd") ?? "";
  const ym = url.searchParams.get("ym") ?? "";
  const type = (url.searchParams.get("type") ?? "") as HouseType;
  const mode = (url.searchParams.get("mode") ?? "sale") as DealMode;
  if (!/^\d{5}$/.test(lawd) || !/^20\d{4}$/.test(ym) || !TYPES.includes(type) || !["sale", "rent"].includes(mode)) {
    return json({ ok: false, reason: "bad_input" }, 400);
  }
  if (!env.DATA_GO_KR_SERVICE_KEY) return json({ ok: false, reason: "no_key" }, 503);
  const key = `imjang/trades/${type}-${mode}/${lawd}/${ym}.json`;
  // 지난달 이전 자료는 거의 안 바뀐다 → 영구, 최근 두 달은 12시간
  const recent = ym >= prevYm(thisYm());
  const hit = await env.DATA.get(key);
  if (hit && (!recent || Date.now() - hit.uploaded.getTime() < 12 * 3600_000)) {
    return new Response(hit.body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, max-age=3600" } });
  }
  const deals: Deal[] = [];
  try {
    for (let page = 1; page < 20; page++) {
      const u = tradeUrl(type, mode, env.DATA_GO_KR_SERVICE_KEY.trim(), lawd, ym, page);
      const res = await fetch(u);
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status} ${redact(text.slice(0, 120))}`);
      const p = parsePage(type, parser.parse(text));
      if (p.error) throw new Error(p.error);
      deals.push(...p.deals);
      if (p.total === null || page * 1000 >= p.total) break;
    }
  } catch (e) {
    return json({ ok: false, reason: "upstream", detail: `국토부 ${type}-${mode}: ${e instanceof Error ? e.message : String(e)}` }, 502);
  }
  const body = JSON.stringify({ ok: true, lawd, ym, type, mode, deals });
  await env.DATA.put(key, body, { httpMetadata: { contentType: "application/json" } });
  return new Response(body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, max-age=3600" } });
}

// ---------- 임장 기록 ----------

type NotesIndex = Record<string, { name: string; gu: string; updatedAt: string; fav: boolean; count: number }>;

async function readIndex(env: ImjangEnv): Promise<NotesIndex> {
  const o = await env.DATA.get(NOTES_INDEX);
  return o ? ((await o.json()) as NotesIndex) : {};
}

async function notes(path: string, req: Request, env: ImjangEnv): Promise<Response> {
  if (path === "/api/notes") return json({ ok: true, index: await readIndex(env) });
  const id = decodeURIComponent(path.slice("/api/notes/".length));
  if (!/^[\w.:-]{1,80}$/.test(id)) return json({ ok: false, reason: "bad_input" }, 400);
  const key = `${NOTES}${id}.json`;
  if (req.method === "GET") {
    const o = await env.DATA.get(key);
    return o ? new Response(o.body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }) : json(null);
  }
  if (req.method === "PUT") {
    const text = await req.text();
    if (text.length > 500_000) return json({ ok: false, reason: "too_large" }, 413);
    let note: { name?: string; gu?: string; fav?: boolean; properties?: unknown[] };
    try {
      note = JSON.parse(text);
    } catch {
      return json({ ok: false, reason: "bad_input" }, 400);
    }
    const updatedAt = new Date().toISOString();
    await env.DATA.put(key, JSON.stringify({ ...note, updatedAt }), { httpMetadata: { contentType: "application/json" } });
    const index = await readIndex(env);
    index[id] = { name: String(note.name ?? ""), gu: String(note.gu ?? ""), updatedAt, fav: !!note.fav, count: Array.isArray(note.properties) ? note.properties.length : 0 };
    await env.DATA.put(NOTES_INDEX, JSON.stringify(index), { httpMetadata: { contentType: "application/json" } });
    return json({ ok: true, updatedAt });
  }
  return json({ error: "method_not_allowed" }, 405);
}

export async function handleImjangApi(path: string, req: Request, url: URL, env: ImjangEnv): Promise<Response> {
  if (path === "/api/districts") return districts(url, env);
  if (path === "/api/trades") return trades(url, env);
  if (path === "/api/notes" || path.startsWith("/api/notes/")) return notes(path, req, env);
  return json({ error: "not_found" }, 404);
}
