/**
 * 한국부동산원 R-ONE 주간 아파트 매매·전세 가격지수 (전국주택가격동향조사 > 주간아파트동향).
 * R-ONE 인증키(REB_API_KEY, https://www.reb.or.kr/r-one/portal/openapi/openApiActKeyPage.do)가 있어야 한다.
 *
 * 통계표 ID 는 R-ONE 통계표 목록에서 주간아파트동향 표 후보 중 이름에 '지수'가 들어간 것을 고른다.
 * 응답은 XML 로 받는다 (Type=json 은 한글이 깨진 적이 있다).
 */
import { XMLParser } from "fast-xml-parser";
import type { IndexFile, IndexSeries } from "../src/lib/types";
import { fetchRetry, redact } from "./http";

const BASE = "https://www.reb.or.kr/r-one/openapi";
/** 주간아파트동향 > 매매가격지수 / 전세가격지수 표 후보 (R-ONE 통계표 목록, 2026-11 기준) */
export const SALE_CANDIDATES = ["T244183132827305", "T242143133025413", "T247243133036080"];
export const JEONSE_CANDIDATES = ["T247713133046872", "T244283133053897", "T247043133061837"];
/** 전국 합계와 수도권(서울·경기·인천) 지역만 남긴다 */
const KEEP = (name: string) => name === "전국" || /(^|[>\s])(수도권|서울|경기|인천)/.test(name);

const parser = new XMLParser({ parseTagValue: false, trimValues: true });
type Row = Record<string, string>;

async function call(key: string, endpoint: string, params: Record<string, string | number>): Promise<{ rows: Row[]; total: number }> {
  const q = new URLSearchParams({ KEY: key, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  const url = `${BASE}/${endpoint}?${q}`;
  const res = await fetchRetry(url);
  const doc = parser.parse(await res.text());
  const root = doc?.[endpoint.replace(".do", "")] ?? Object.values(doc ?? {}).find((v) => typeof v === "object");
  const result = doc?.RESULT ?? root?.head?.RESULT ?? root?.RESULT;
  const code = String(result?.CODE ?? "");
  if (code === "INFO-200") return { rows: [], total: 0 };
  if (code !== "INFO-000") throw new Error(`R-ONE ${endpoint}: ${code || "응답 해석 실패"} ${result?.MESSAGE ?? ""} (${redact(url)})`);
  const raw = root?.row;
  const rows: Row[] = !raw ? [] : Array.isArray(raw) ? raw : [raw];
  return { rows, total: Number(root?.head?.list_total_count ?? rows.length) };
}

async function all(key: string, endpoint: string, params: Record<string, string | number>): Promise<Row[]> {
  const out: Row[] = [];
  for (let p = 1; p < 200; p++) {
    const { rows, total } = await call(key, endpoint, { ...params, pIndex: p, pSize: 1000 });
    out.push(...rows);
    if (!rows.length || out.length >= total) break;
  }
  return out;
}

/** 후보 중 이름이 '지수'이고 '변동'·'증감'이 아닌 표. 없으면 첫 후보 */
export function pickTable(list: { STATBL_ID: string; STATBL_NM: string }[], candidates: string[]): { id: string; name: string } {
  const named = candidates.map((id) => ({ id, name: list.find((t) => t.STATBL_ID === id)?.STATBL_NM ?? "" }));
  const good = named.find((t) => /지수/.test(t.name) && !/변동|증감|기여/.test(t.name));
  return good ?? named.find((t) => t.name) ?? named[0];
}

/** 데이터 행을 지역별 시계열로 묶는다 */
export function toSeries(rows: Row[]): IndexSeries[] {
  const by = new Map<string, [string, number][]>();
  for (const r of rows) {
    const name = (r.CLS_FULLNM || r.CLS_NM || "").trim();
    const v = Number(r.DTA_VAL);
    if (!name || !KEEP(name) || !Number.isFinite(v)) continue;
    if (r.ITM_NM && !/지수/.test(r.ITM_NM)) continue;
    const a = by.get(name) ?? [];
    a.push([String(r.WRTTIME_IDTFR_ID), v]);
    by.set(name, a);
  }
  return [...by].map(([name, points]) => ({ name, points: points.sort((a, b) => a[0].localeCompare(b[0])) })).sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

export async function fetchWeeklyIndex(key: string, asof: string): Promise<IndexFile> {
  const list = (await all(key, "SttsApiTbl.do", {})) as unknown as { STATBL_ID: string; STATBL_NM: string }[];
  const sale = pickTable(list, SALE_CANDIDATES);
  const jeonse = pickTable(list, JEONSE_CANDIDATES);
  console.log(`R-ONE 표: 매매 ${sale.id} ${sale.name} / 전세 ${jeonse.id} ${jeonse.name}`);
  const start = String(Number(asof.slice(0, 4)) - 1);
  const get = (id: string) => all(key, "SttsApiTblData.do", { STATBL_ID: id, DTACYCLE_CD: "WK", START_WRTTIME: start });
  const [s, j] = await Promise.all([get(sale.id), get(jeonse.id)]);
  return { v: 1, asof, source: `한국부동산원 R-ONE ${sale.name} · ${jeonse.name}`, sale: toSeries(s), jeonse: toSeries(j) };
}
