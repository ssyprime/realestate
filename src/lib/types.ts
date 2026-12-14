/** 공통 데이터 형식. 배치(batch/)가 만들고 화면(web/)이 읽는다. */

export type Band = "59" | "84";
export type GeoGrade = "exact" | "approx" | "failed";

/** [단지번호, 계약일 YYYYMMDD, 전용면적×100, 층(null 가능), 거래가(만원)] */
export type TradeTuple = [number, number, number, number | null, number];

/**
 * 전월세 [단지번호, 계약일 YYYYMMDD, 전용면적×100, 층(null 가능), 보증금(만원), 월세(만원, 0=전세), 갱신(1) 여부]
 * 매매 거래가 있는 단지만 담는다.
 */
export type RentTuple = [number, number, number, number | null, number, number, 0 | 1];

export interface Complex {
  name: string;
  umd: string;
  jibun: string;
  buildYear: string | null;
  lat: number | null;
  lng: number | null;
  geo: GeoGrade;
}

export interface OfferingModel {
  type: string;
  exclM2: number | null;
  supplyM2: number | null;
  households: number | null;
  specialHouseholds: number | null;
  topAmount: number | null; // 최고 분양가(만원)
  compRate: number | null; // 일반공급 1순위 경쟁률
}

export interface Offering {
  noticeNo: string;
  name: string;
  noticeDate: string; // YYYY-MM-DD
  address: string;
  umd: string;
  totalUnits: number | null;
  moveIn: string | null; // YYYYMM
  builder: string | null;
  lat: number | null;
  lng: number | null;
  geo: GeoGrade;
  models: OfferingModel[];
}

export interface Bundle {
  v: 1;
  meta: {
    lawd: string;
    sido: string;
    sgg: string;
    asof: string;
    generatedAt: string;
    tradeMin: string | null;
    tradeMax: string | null;
  };
  complexes: Complex[];
  trades: TradeTuple[];
  /** 전월세 (최근 RENT_MONTHS 개월). 전월세 수집 전 묶음에는 없다 */
  rents?: RentTuple[];
  offerings: Offering[];
  umdGeo: Record<string, [number, number]>;
}

export interface Region {
  lawd: string;
  sido: string;
  sgg: string;
  umds: string[];
  /** 시군구 중심 [lat, lng] (단지 좌표 평균) */
  c: [number, number] | null;
  /** 중심에서 가장 먼 단지까지 거리(km) */
  r: number;
  hasBundle: boolean;
}

export interface Meta {
  v: 1;
  version: string;
  asof: string; // YYYY-MM-DD
  generatedAt: string;
  windowFrom: string;
  provisionalMonths: string[];
  bands: Record<Band, [number, number]>;
  pyeongM2: number;
  counts: { bundles: number; trades: number; complexes: number; offerings: number; rents?: number };
  sources: Record<string, string | null>;
  dev: boolean;
}

/** 주간 랭킹용: 최근 며칠 사이 새로 공개된 매매 거래 하나 */
export interface WeeklyEntry {
  lawd: string;
  sido: string;
  sgg: string;
  name: string;
  umd: string;
  lat: number | null;
  lng: number | null;
  ymd: number;
  area100: number;
  floor: number | null;
  amount: number;
  /** 같은 단지·같은 주택형 이전 최고가 [금액, 계약일] */
  prevMax: [number, number] | null;
  /** 같은 주택형 직전 거래 [금액, 계약일] */
  prevLast: [number, number] | null;
  /** 같은 주택형 최근 12개월 신규 전세 중위 */
  jeonse: number | null;
  /** 처음 공개된 배치 날짜 YYYY-MM-DD */
  seen: string;
}

export interface WeeklyFile {
  v: 1;
  asof: string;
  entries: WeeklyEntry[];
}

/** 한국부동산원 주간 아파트 가격지수 */
export interface IndexSeries {
  /** 지역 전체 이름 (예: "서울>강북지역>성북구") */
  name: string;
  /** [주 식별자(YYYYWW), 지수] */
  points: [string, number][];
}
export interface IndexFile {
  v: 1;
  asof: string;
  source: string;
  sale: IndexSeries[];
  jeonse: IndexSeries[];
}
