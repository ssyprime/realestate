import { fetchRetry } from "./http";
import type { OfferingModel } from "../src/lib/types";

/** 한국부동산원 청약홈 분양정보 (공공데이터포털 odcloud) */
const BASE = "https://api.odcloud.kr/api";
const DETAIL = `${BASE}/ApplyhomeInfoDetailSvc/v1/getAPTLttotPblancDetail`;
const MODEL = `${BASE}/ApplyhomeInfoDetailSvc/v1/getAPTLttotPblancMdl`;
const CMPET = `${BASE}/ApplyhomeInfoCmpetRtSvc/v1/getAPTLttotPblancCmpet`;

export interface RawOffering {
  houseManageNo: string;
  pblancNo: string;
  name: string;
  address: string;
  area: string; // 서울/인천/경기
  noticeDate: string; // YYYY-MM-DD
  totalUnits: number | null;
  moveIn: string | null;
  builder: string | null;
  models: OfferingModel[];
}

type Row = Record<string, unknown>;

async function all(url: string, serviceKey: string, cond: Record<string, string>): Promise<Row[]> {
  const rows: Row[] = [];
  for (let page = 1; page < 100; page++) {
    const q = new URLSearchParams({ page: String(page), perPage: "500", serviceKey });
    for (const [k, v] of Object.entries(cond)) q.set(`cond[${k}]`, v);
    const res = await fetchRetry(`${url}?${q}`);
    if (!res.ok) throw new Error(`청약홈 HTTP ${res.status} ${url.split("/").pop()}`);
    const j = (await res.json()) as { data?: Row[]; totalCount?: number; matchCount?: number };
    rows.push(...(j.data ?? []));
    const total = j.matchCount ?? j.totalCount ?? 0;
    if (page * 500 >= total) break;
  }
  return rows;
}

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const n = (v: unknown) => {
  const x = Number(s(v).replace(/,/g, ""));
  return s(v) !== "" && Number.isFinite(x) ? x : null;
};

/** fromDate(YYYY-MM-DD) 이후 모집공고된 수도권 아파트(APT) 일반분양 */
export async function fetchOfferings(serviceKey: string, areas: string[], fromDate: string): Promise<RawOffering[]> {
  const out: RawOffering[] = [];
  for (const area of areas) {
    const details = await all(DETAIL, serviceKey, {
      "SUBSCRPT_AREA_CODE_NM::EQ": area,
      "RCRIT_PBLANC_DE::GTE": fromDate,
    });
    for (const d of details) {
      if (s(d.HOUSE_SECD) && s(d.HOUSE_SECD) !== "01") continue; // 01 = APT
      out.push({
        houseManageNo: s(d.HOUSE_MANAGE_NO),
        pblancNo: s(d.PBLANC_NO),
        name: s(d.HOUSE_NM),
        address: s(d.HSSPLY_ADRES),
        area,
        noticeDate: s(d.RCRIT_PBLANC_DE).slice(0, 10),
        totalUnits: n(d.TOT_SUPLY_HSHLDCO),
        moveIn: s(d.MVN_PREARNGE_YM) || null,
        builder: s(d.CNSTRCT_ENTRPS_NM) || null,
        models: [],
      });
    }
  }
  // 주택형별 분양가·세대수, 1순위 경쟁률 (공고 단위로 조회)
  for (const o of out) {
    const cond = { "HOUSE_MANAGE_NO::EQ": o.houseManageNo };
    const [models, cmpet] = await Promise.all([
      all(MODEL, serviceKey, cond).catch(() => [] as Row[]),
      all(CMPET, serviceKey, cond).catch(() => [] as Row[]),
    ]);
    const rate = new Map<string, number>();
    for (const c of cmpet) {
      const rank = s(c.SUBSCRPT_RANK_CODE ?? c.RANK);
      if (rank && rank !== "1") continue;
      const r = n(c.CMPET_RATE);
      const ty = s(c.HOUSE_TY);
      if (r !== null && ty && !rate.has(ty)) rate.set(ty, r);
    }
    o.models = models.map((m) => {
      const ty = s(m.HOUSE_TY);
      return {
        type: ty,
        exclM2: n(ty.replace(/[A-Z]+$/i, "")),
        supplyM2: n(m.SUPLY_AR),
        households: n(m.SUPLY_HSHLDCO),
        specialHouseholds: n(m.SPSPLY_HSHLDCO),
        topAmount: n(m.LTTOT_TOP_AMOUNT),
        compRate: rate.get(ty) ?? null,
      };
    });
  }
  return out;
}
