/** 공통 데이터 형식. 배치(batch/)가 만들고 화면(web/)이 읽는다. */

export type Band = "59" | "84";
export type GeoGrade = "exact" | "approx" | "failed";

/** [단지번호, 계약일 YYYYMMDD, 전용면적×100, 층(null 가능), 거래가(만원)] */
export type TradeTuple = [number, number, number, number | null, number];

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
  counts: { bundles: number; trades: number; complexes: number; offerings: number };
  sources: Record<string, string | null>;
  dev: boolean;
}
