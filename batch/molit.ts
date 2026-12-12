import { XMLParser } from "fast-xml-parser";
import { fetchRetry, redact } from "./http";

/** 국토교통부 아파트 매매 실거래가 상세 자료 */
const ENDPOINT = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev";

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

const parser = new XMLParser({ parseTagValue: false, trimValues: true });
const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : NaN;
};

/** 한 시군구·한 달 거래 전체 (해제 거래 제외) */
export async function fetchAptTrades(serviceKey: string, lawd: string, ym: string): Promise<RawTrade[]> {
  const out: RawTrade[] = [];
  for (let page = 1; page < 50; page++) {
    const url = `${ENDPOINT}?serviceKey=${encodeURIComponent(serviceKey)}&LAWD_CD=${lawd}&DEAL_YMD=${ym}&pageNo=${page}&numOfRows=1000`;
    const res = await fetchRetry(url);
    const text = await res.text();
    const doc = parser.parse(text);
    const header = doc?.response?.header ?? doc?.OpenAPI_ServiceResponse?.cmmMsgHeader;
    const code = String(header?.resultCode ?? header?.returnReasonCode ?? "");
    if (code && code !== "00" && code !== "000") {
      throw new Error(`MOLIT ${lawd} ${ym}: ${code} ${header?.resultMsg ?? header?.returnAuthMsg ?? ""} (${redact(url)})`);
    }
    const body = doc?.response?.body;
    const raw = body?.items?.item;
    const items: Record<string, unknown>[] = !raw ? [] : Array.isArray(raw) ? raw : [raw];
    for (const it of items) {
      if (String(it.cdealType ?? "").trim()) continue; // 해제(취소) 거래
      const y = num(it.dealYear), m = num(it.dealMonth), d = num(it.dealDay);
      const area = num(it.excluUseAr), amount = num(it.dealAmount), floor = num(it.floor);
      if (![y, m, d, area, amount].every(Number.isFinite)) continue;
      out.push({
        aptSeq: String(it.aptSeq ?? "").trim(),
        aptNm: String(it.aptNm ?? "").trim(),
        umdNm: String(it.umdNm ?? "").trim(),
        jibun: String(it.jibun ?? "").trim(),
        buildYear: it.buildYear ? String(it.buildYear).trim() : null,
        area100: Math.round(area * 100),
        ymd: y * 10000 + m * 100 + d,
        floor: Number.isFinite(floor) ? floor : null,
        amount,
      });
    }
    const total = num(body?.totalCount);
    if (!Number.isFinite(total) || page * 1000 >= total) break;
  }
  return out;
}
