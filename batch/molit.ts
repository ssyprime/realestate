import { XMLParser } from "fast-xml-parser";
import { fetchRetry, redact } from "./http";

/** 국토교통부 아파트 매매 실거래가 상세 자료 */
const TRADE_ENDPOINT = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev";
/** 국토교통부 아파트 전월세 실거래가 자료 (data.go.kr 15126474, 별도 활용신청 필요) */
const RENT_ENDPOINT = "https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent";

export interface RawTrade {
  aptSeq: string;
  aptNm: string;
  umdNm: string;
  jibun: string;
  buildYear: string | null;
  area100: number;
  ymd: number;
  floor: number | null;
  amount: number; // 만원
}

export interface RawRent {
  aptSeq: string;
  aptNm: string;
  umdNm: string;
  jibun: string;
  area100: number;
  ymd: number;
  floor: number | null;
  deposit: number; // 보증금(만원)
  monthly: number; // 월세(만원), 0 이면 전세
  renew: boolean; // 계약구분이 '갱신'
}

const parser = new XMLParser({ parseTagValue: false, trimValues: true });
const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : NaN;
};
const str = (v: unknown) => String(v ?? "").trim();

/** 한 시군구·한 달 응답의 item 을 모두 모은다 (페이지 순회) */
async function fetchItems(endpoint: string, label: string, serviceKey: string, lawd: string, ym: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let page = 1; page < 50; page++) {
    const url = `${endpoint}?serviceKey=${encodeURIComponent(serviceKey)}&LAWD_CD=${lawd}&DEAL_YMD=${ym}&pageNo=${page}&numOfRows=1000`;
    const res = await fetchRetry(url);
    const text = await res.text();
    const doc = parser.parse(text);
    const header = doc?.response?.header ?? doc?.OpenAPI_ServiceResponse?.cmmMsgHeader;
    const code = String(header?.resultCode ?? header?.returnReasonCode ?? "");
    if (code && code !== "00" && code !== "000") {
      throw new Error(`${label} ${lawd} ${ym}: ${code} ${header?.resultMsg ?? header?.returnAuthMsg ?? ""} (${redact(url)})`);
    }
    if (!doc?.response) throw new Error(`${label} ${lawd} ${ym}: 응답 형식이 아닙니다 (HTTP ${res.status}) ${text.slice(0, 120)}`);
    const body = doc.response.body;
    const raw = body?.items?.item;
    out.push(...(!raw ? [] : Array.isArray(raw) ? raw : [raw]));
    const total = num(body?.totalCount);
    if (!Number.isFinite(total) || page * 1000 >= total) break;
  }
  return out;
}

/** 한 시군구·한 달 매매 거래 전체 (해제 거래 제외) */
export async function fetchAptTrades(serviceKey: string, lawd: string, ym: string): Promise<RawTrade[]> {
  const out: RawTrade[] = [];
  for (const it of await fetchItems(TRADE_ENDPOINT, "MOLIT", serviceKey, lawd, ym)) {
    if (str(it.cdealType)) continue; // 해제(취소) 거래
    const y = num(it.dealYear), m = num(it.dealMonth), d = num(it.dealDay);
    const area = num(it.excluUseAr), amount = num(it.dealAmount), floor = num(it.floor);
    if (![y, m, d, area, amount].every(Number.isFinite)) continue;
    out.push({
      aptSeq: str(it.aptSeq),
      aptNm: str(it.aptNm),
      umdNm: str(it.umdNm),
      jibun: str(it.jibun),
      buildYear: it.buildYear ? str(it.buildYear) : null,
      area100: Math.round(area * 100),
      ymd: y * 10000 + m * 100 + d,
      floor: Number.isFinite(floor) ? floor : null,
      amount,
    });
  }
  return out;
}

/** 한 시군구·한 달 전월세 거래 전체 */
export async function fetchAptRents(serviceKey: string, lawd: string, ym: string): Promise<RawRent[]> {
  const out: RawRent[] = [];
  for (const it of await fetchItems(RENT_ENDPOINT, "MOLIT 전월세", serviceKey, lawd, ym)) {
    const rent = parseRentItem(it);
    if (rent) out.push(rent);
  }
  return out;
}

/** 전월세 item 하나를 정리한다. 날짜·면적·보증금이 없으면 null */
export function parseRentItem(it: Record<string, unknown>): RawRent | null {
  const y = num(it.dealYear), m = num(it.dealMonth), d = num(it.dealDay);
  const area = num(it.excluUseAr), deposit = num(it.deposit), floor = num(it.floor);
  const monthly = num(it.monthlyRent);
  if (![y, m, d, area, deposit].every(Number.isFinite)) return null;
  return {
    aptSeq: str(it.aptSeq),
    aptNm: str(it.aptNm),
    umdNm: str(it.umdNm),
    jibun: str(it.jibun),
    area100: Math.round(area * 100),
    ymd: y * 10000 + m * 100 + d,
    floor: Number.isFinite(floor) ? floor : null,
    deposit,
    monthly: Number.isFinite(monthly) ? monthly : 0,
    renew: str(it.contractType) === "갱신",
  };
}
