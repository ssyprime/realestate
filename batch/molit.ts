import { XMLParser } from "fast-xml-parser";
import { fetchRetry, redact } from "./http";

/** 국토교통부 아파트 매매 실거래가 상세 자료 */
const TRADE_ENDPOINT = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev";
/** 국토교통부 아파트 전월세 실거래가 자료 (매매와 별도로 활용신청이 필요하다) */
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

/** 전월세 계약 한 건. 전월세 자료에는 단지 일련번호(aptSeq)가 없다. */
export interface RawRent {
  aptNm: string;
  umdNm: string;
  jibun: string;
  buildYear: string | null;
  area100: number;
  ymd: number;
  floor: number | null;
  deposit: number; // 보증금(만원)
  monthlyRent: number; // 월세(만원), 전세는 0
}

type Item = Record<string, unknown>;

const parser = new XMLParser({ parseTagValue: false, trimValues: true });
const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : NaN;
};
const str = (v: unknown) => String(v ?? "").trim();

/** 한 시군구·한 달 응답의 item 전체 (1000건씩 페이지를 넘긴다) */
async function fetchItems(endpoint: string, label: string, serviceKey: string, lawd: string, ym: string, strict = false): Promise<Item[]> {
  const out: Item[] = [];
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
    if (strict && !doc?.response) {
      // 승인되지 않은 서비스는 XML 대신 "Forbidden" 같은 글자만 돌려줄 때가 있다.
      // 매매 쪽은 기존 동작(빈 결과)을 그대로 두고, 전월세만 실패로 센다.
      throw new Error(`${label} ${lawd} ${ym}: HTTP ${res.status} ${text.slice(0, 80)} (${redact(url)})`);
    }
    const body = doc?.response?.body;
    const raw = body?.items?.item;
    out.push(...(!raw ? [] : Array.isArray(raw) ? raw : [raw]));
    const total = num(body?.totalCount);
    if (!Number.isFinite(total) || page * 1000 >= total) break;
  }
  return out;
}

/** 매매 item → RawTrade (해제 거래와 숫자가 빠진 건 null) */
export function toTrade(it: Item): RawTrade | null {
  if (str(it.cdealType)) return null; // 해제(취소) 거래
  const y = num(it.dealYear), m = num(it.dealMonth), d = num(it.dealDay);
  const area = num(it.excluUseAr), amount = num(it.dealAmount), floor = num(it.floor);
  if (![y, m, d, area, amount].every(Number.isFinite)) return null;
  return {
    aptSeq: str(it.aptSeq),
    aptNm: str(it.aptNm),
    umdNm: str(it.umdNm),
    jibun: str(it.jibun),
    buildYear: it.buildYear ? str(it.buildYear) : null,
    area100: Math.round(area * 100),
    ymd: y * 10000 + m * 100 + d,
    floor: Number.isFinite(floor) ? floor : null,
    amount,
  };
}

/** 전월세 item → RawRent (숫자가 빠진 건 null) */
export function toRent(it: Item): RawRent | null {
  const y = num(it.dealYear), m = num(it.dealMonth), d = num(it.dealDay);
  const area = num(it.excluUseAr), floor = num(it.floor);
  const deposit = str(it.deposit) ? num(it.deposit) : NaN; // 빈 칸을 0원으로 읽지 않게
  const rentRaw = str(it.monthlyRent);
  const monthlyRent = rentRaw ? num(rentRaw) : 0;
  if (![y, m, d, area, deposit, monthlyRent].every(Number.isFinite)) return null;
  return {
    aptNm: str(it.aptNm),
    umdNm: str(it.umdNm),
    jibun: str(it.jibun),
    buildYear: it.buildYear ? str(it.buildYear) : null,
    area100: Math.round(area * 100),
    ymd: y * 10000 + m * 100 + d,
    floor: Number.isFinite(floor) ? floor : null,
    deposit,
    monthlyRent,
  };
}

/** 한 시군구·한 달 매매 거래 전체 (해제 거래 제외) */
export async function fetchAptTrades(serviceKey: string, lawd: string, ym: string): Promise<RawTrade[]> {
  const items = await fetchItems(TRADE_ENDPOINT, "MOLIT", serviceKey, lawd, ym);
  return items.map(toTrade).filter((t): t is RawTrade => t !== null);
}

/** 한 시군구·한 달 전월세 계약 전체 */
export async function fetchAptRents(serviceKey: string, lawd: string, ym: string): Promise<RawRent[]> {
  const items = await fetchItems(RENT_ENDPOINT, "MOLIT 전월세", serviceKey, lawd, ym, true);
  return items.map(toRent).filter((t): t is RawRent => t !== null);
}
