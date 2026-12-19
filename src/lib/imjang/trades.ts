// 국토부 실거래가(data.go.kr) 4종 × 매매/전월세 를 한 형식으로

export type HouseType = "apt" | "rh" | "sh" | "offi";
export type DealMode = "sale" | "rent";

export const HOUSE_LABEL: Record<HouseType, string> = { apt: "아파트", rh: "연립다세대", sh: "단독다가구", offi: "오피스텔" };

const SVC: Record<HouseType, Record<DealMode, string>> = {
  apt: { sale: "RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev", rent: "RTMSDataSvcAptRent/getRTMSDataSvcAptRent" },
  rh: { sale: "RTMSDataSvcRHTrade/getRTMSDataSvcRHTrade", rent: "RTMSDataSvcRHRent/getRTMSDataSvcRHRent" },
  sh: { sale: "RTMSDataSvcSHTrade/getRTMSDataSvcSHTrade", rent: "RTMSDataSvcSHRent/getRTMSDataSvcSHRent" },
  offi: { sale: "RTMSDataSvcOffiTrade/getRTMSDataSvcOffiTrade", rent: "RTMSDataSvcOffiRent/getRTMSDataSvcOffiRent" },
};

export function tradeUrl(type: HouseType, mode: DealMode, serviceKey: string, lawd: string, ym: string, page: number): string {
  return `https://apis.data.go.kr/1613000/${SVC[type][mode]}?serviceKey=${encodeURIComponent(serviceKey)}&LAWD_CD=${lawd}&DEAL_YMD=${ym}&pageNo=${page}&numOfRows=1000`;
}

export interface Deal {
  name: string; // 단지·건물명 (단독다가구는 주택유형)
  umd: string; // 법정동
  jibun: string;
  area: number | null; // 전용(단독은 연면적) ㎡
  land: number | null; // 대지권·대지면적 ㎡
  floor: number | null;
  built: number | null;
  date: string; // YYYY-MM-DD
  price: number | null; // 매매가 만원
  deposit: number | null; // 보증금 만원
  monthly: number | null; // 월세 만원
  term: string | null; // 계약기간
  renewal: string | null; // 신규/갱신
}

const num = (v: unknown): number | null => {
  const s = String(v ?? "").replace(/,/g, "").trim();
  if (!s) return null;
  const x = Number(s);
  return Number.isFinite(x) ? x : null;
};
const str = (v: unknown) => String(v ?? "").trim();

/** fast-xml-parser 로 읽은 item 하나 → Deal (해제 거래면 null) */
export function toDeal(type: HouseType, it: Record<string, unknown>): Deal | null {
  if (str(it.cdealType)) return null;
  const y = num(it.dealYear), m = num(it.dealMonth), d = num(it.dealDay);
  if (y === null || m === null || d === null) return null;
  const name =
    type === "apt" ? str(it.aptNm) : type === "rh" ? str(it.mhouseNm) : type === "offi" ? str(it.offiNm) : str(it.houseType) || "단독다가구";
  return {
    name,
    umd: str(it.umdNm),
    jibun: str(it.jibun),
    area: num(type === "sh" ? it.totalFloorAr : it.excluUseAr),
    land: num(type === "sh" ? it.plottageAr : it.landAr),
    floor: num(it.floor),
    built: num(it.buildYear),
    date: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
    price: num(it.dealAmount),
    deposit: num(it.deposit),
    monthly: num(it.monthlyRent),
    term: str(it.contractTerm) || null,
    renewal: str(it.contractType) || null,
  };
}

export interface ParsedPage {
  deals: Deal[];
  total: number | null;
  error: string | null;
}

/** XML 을 parse 한 객체 → 한 페이지 결과 */
export function parsePage(type: HouseType, doc: any): ParsedPage { // eslint-disable-line @typescript-eslint/no-explicit-any
  const header = doc?.response?.header ?? doc?.OpenAPI_ServiceResponse?.cmmMsgHeader;
  const code = str(header?.resultCode ?? header?.returnReasonCode);
  if (code && code !== "00" && code !== "000") {
    return { deals: [], total: null, error: `${code} ${str(header?.resultMsg ?? header?.returnAuthMsg ?? header?.errMsg)}`.trim() };
  }
  if (!doc?.response?.body) return { deals: [], total: null, error: "응답 형식이 다릅니다" };
  const raw = doc.response.body.items?.item;
  const items: Record<string, unknown>[] = !raw ? [] : Array.isArray(raw) ? raw : [raw];
  return { deals: items.map((it) => toDeal(type, it)).filter((x): x is Deal => x !== null), total: num(doc.response.body.totalCount), error: null };
}
