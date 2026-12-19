// 서울시 정비구역(ArcGIS 레이어) → 화면용 구역 목록

import { stageGroup, stageIndex, type Law } from "./stage";

export interface District {
  id: string; // 원본 고유값 (PRESENT_SN 또는 OBJECTID)
  name: string;
  gu: string; // 자치구명
  guCode: string;
  law: Law;
  kind: string; // 사업구분 이름 (신속통합기획, 모아타운 …)
  category: string; // 대분류 코드 BZ100 정비사업 / BZ200 소규모정비 …
  stage: string; // 진행단계 원문 (모르면 코드)
  group: string; // 색 그룹 key
  step: number | null; // 단계 번호
  areaSqm: number | null;
  notice: string | null; // 고시번호
  center: [number, number]; // lat, lng
  rings: [number, number][][]; // [lat, lng] 소수 6자리
}

export const SEOUL_GU: [string, string][] = [
  ["11110", "종로구"], ["11140", "중구"], ["11170", "용산구"], ["11200", "성동구"], ["11215", "광진구"],
  ["11230", "동대문구"], ["11260", "중랑구"], ["11290", "성북구"], ["11305", "강북구"], ["11320", "도봉구"],
  ["11350", "노원구"], ["11380", "은평구"], ["11410", "서대문구"], ["11440", "마포구"], ["11470", "양천구"],
  ["11500", "강서구"], ["11530", "구로구"], ["11545", "금천구"], ["11560", "영등포구"], ["11590", "동작구"],
  ["11620", "관악구"], ["11650", "서초구"], ["11680", "강남구"], ["11710", "송파구"], ["11740", "강동구"],
];
const GU_NAME = new Map(SEOUL_GU);

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

interface Feature {
  attributes?: Record<string, unknown>;
  geometry?: { rings?: number[][][] };
}

/** 진행코드(PROPEL_CD) → 단계명. "PP"+사업유형 2자리+순서 2자리. 원본 레이어에 코드표가 없어 따로 둔다 */
export type StageNames = Record<string, string>;
export const STAGE_NAMES: StageNames = {
  PP0101: "대상지선정", PP0103: "기획완료", PP0105: "취소",
  PP0201: "입안제안", PP0202: "열람공고", PP0203: "위원회심의", PP0204: "구역지정", PP0205: "추진위구성", PP0206: "조합설립인가", PP0207: "건축심의", PP0208: "사업시행인가", PP0209: "관리처분계획인가", PP0210: "착공", PP0211: "준공", PP0212: "취소",
  PP0301: "대상지선정", PP0302: "정비계획수립", PP0303: "위원회심의", PP0304: "구역지정", PP0305: "사업시행인가", PP0306: "착공", PP0307: "준공(일부)", PP0308: "준공",
  PP0401: "수립범위 자문", PP0402: "대상지선정", PP0404: "사전자문", PP0405: "위원회심의", PP0406: "관리지역고시", PP0407: "취소",
  PP0500: "조합설립인가 추진중(연번부여)", PP0501: "조합설립인가", PP0502: "건축심의", PP0503: "사업시행인가", PP0504: "착공", PP0505: "준공", PP0506: "중단",
  PP0601: "주민합의체 구성", PP0602: "건축심의", PP0603: "사업시행인가", PP0604: "착공", PP0605: "준공", PP0606: "중단",
  PP0701: "조합설립추진중", PP0702: "조합설립인가", PP0703: "건축심의", PP0704: "사업시행계획인가", PP0705: "착공", PP0706: "준공", PP0707: "중단",
  PP0801: "대상지선정", PP0802: "사전검토", PP0803: "입안제안", PP0804: "열람공고", PP0805: "위원회심의", PP0806: "구역지정", PP0807: "건축심의", PP0808: "사업계획승인", PP0809: "착공", PP0810: "준공", PP0811: "취소",
  PP0901: "대상지선정", PP0902: "통심위 사전자문", PP0903: "입안제안", PP0904: "열람공고", PP0905: "위원회심의", PP0906: "구역지정", PP0907: "건축심의", PP0908: "사업계획승인", PP0909: "건축허가", PP0910: "착공", PP0911: "사용승인", PP0912: "입주", PP0913: "취소",
  PP1001: "지구지정", PP1002: "지구변경", PP1003: "지구해제",
  PP1101: "대상지선정", PP1102: "촉진계획수립(변경)", PP1103: "열람공고", PP1104: "위원회심의", PP1105: "구역지정", PP1106: "구역취소", PP1107: "추진위구성", PP1108: "조합설립인가", PP1109: "건축심의", PP1110: "사업시행인가", PP1111: "관리처분계획인가", PP1112: "착공", PP1113: "준공",
  PP1201: "예정지구지정", PP1202: "후보지선정", PP1203: "지구지정", PP1204: "설계공모완료", PP1205: "사업계획승인", PP1206: "착공", PP1207: "준공", PP1208: "입주중", PP1209: "후보지철회", PP1210: "해제",
  PP1301: "입안제안", PP1302: "열람공고", PP1303: "위원회심의", PP1304: "구역지정", PP1307: "구역지정해제",
  PP1401: "조합설립인가", PP1402: "1차 안전진단", PP1403: "건축심의", PP1405: "2차 안전진단", PP1406: "착공", PP1407: "준공", PP1408: "취소",
  PP1501: "추진계획수립중", PP1502: "추진계획승인", PP1503: "조합설립인가", PP1505: "관리처분계획인가", PP1506: "착공", PP1507: "준공", PP1508: "중단(실효)",
  PP1601: "대상지선정", PP1602: "활성화계획수립", PP1603: "마중물사업(추진중)", PP1605: "취소",
  PP1701: "구역지정", PP1702: "구역해제",
  PP1801: "대상지선정", PP1802: "통심위 사전자문", PP1803: "입안제안", PP1805: "위원회심의", PP1806: "구역지정", PP1807: "건축심의", PP1808: "사업계획승인", PP1809: "착공", PP1810: "준공", PP1811: "취소",
  PP1901: "입주자 모집공고 중", PP1902: "입주자 모집공고 완료",
  PP2001: "입안제안", PP2002: "열람공고", PP2003: "위원회심의", PP2005: "지구계획승인(변경)", PP2006: "착공", PP2007: "준공", PP2008: "구역지정해제",
  PP2101: "구역지정", PP2102: "구역변경", PP2103: "구역해제",
  PP2201: "대상지 선정", PP2202: "제안서접수", PP2203: "협상조정협의회 운영", PP2204: "협상완료", PP2206: "도시건축공동위 심의", PP2207: "결정고시", PP2208: "인허가 절차", PP2209: "착공", PP2210: "준공", PP2211: "제외",
};

/** 사업구분(ATRB_SE, LCLAS_CL) → 이름 */
export const BIZ_NAMES: Record<string, string> = {
  BZ100: "정비사업", BZ200: "소규모정비", BZ300: "주택공급", BZ400: "재정비촉진", BZ500: "국토부사업", BZ600: "기타사업",
  BZ101: "신속통합기획", BZ102: "재개발(도시정비형)", BZ103: "재개발(주택정비형)", BZ104: "재건축(단독)", BZ105: "재건축(공동)", BZ107: "주거환경개선(관리형)", BZ108: "주거환경개선(정비형)",
  BZ201: "모아타운", BZ202: "가로주택정비사업", BZ203: "자율주택정비사업", BZ204: "소규모재건축사업", BZ205: "소규모재개발사업",
  BZ301: "장기전세주택", BZ302: "역세권 활성화", BZ303: "청년안심주택", BZ304: "어르신안심주택", BZ305: "신혼부부안심주택", BZ306: "미리내집",
  BZ401: "재정비촉진지구", BZ402: "재정비촉진구역", BZ403: "존치정비구역", BZ404: "존치관리구역",
  BZ501: "공공주택지구조성사업", BZ502: "도심 공공주택 복합사업",
  BZ601: "도시개발사업", BZ602: "공동주택리모델링사업", BZ603: "시장정비사업", BZ604: "도시재생활성화지역", BZ606: "사전협상제",
};

/** 대분류: 사업구분 코드 앞 3자리 + "00" (BZ202 처럼 원본 대분류가 섞인 경우가 있어 코드로 정한다) */
export const CATEGORIES = ["BZ100", "BZ200", "BZ400", "BZ300", "BZ500", "BZ600"] as const;
export const categoryOf = (atrb: string) => (/^BZ\d/.test(atrb) ? `${atrb.slice(0, 3)}00` : "BZ600");

export function toDistrict(f: Feature, stageNames: StageNames = STAGE_NAMES): District | null {
  const a = f.attributes ?? {};
  const rings = (f.geometry?.rings ?? [])
    .map((ring) => ring.filter((p) => p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])).map(([x, y]) => [r6(y), r6(x)] as [number, number]))
    .filter((r) => r.length >= 3);
  if (!rings.length) return null;
  const s = (k: string) => String(a[k] ?? "").trim();
  const guCode = s("SIGNGU_SE");
  const atrb = s("ATRB_SE");
  const law: Law = atrb.startsWith("BZ2") ? "binjip" : "dojeong";
  const code = s("PROPEL_CD");
  const stage = stageNames[code] || (code ? `단계 미상(${code})` : "단계 미상");
  // 중심: 바깥 고리 꼭짓점 평균 (작은 구역이라 충분)
  const outer = rings.reduce((big, r) => (r.length > big.length ? r : big), rings[0]);
  const lat = outer.reduce((t, p) => t + p[0], 0) / outer.length;
  const lng = outer.reduce((t, p) => t + p[1], 0) / outer.length;
  const area = Number(a.DGM_AR);
  return {
    id: s("PRESENT_SN") || `O${s("OBJECTID")}`,
    name: s("DGM_NM") || "(이름 없음)",
    gu: GU_NAME.get(guCode) ?? guCode,
    guCode,
    law,
    kind: BIZ_NAMES[atrb] || atrb || "사업구분 없음",
    category: categoryOf(atrb),
    stage,
    group: stageGroup(stage).key,
    step: stageIndex(stage, law),
    areaSqm: Number.isFinite(area) && area > 0 ? Math.round(area) : null,
    notice: s("NTFC_SN") || null,
    center: [r6(lat), r6(lng)],
    rings,
  };
}

export function toDistricts(features: Feature[], stageNames: StageNames = STAGE_NAMES): District[] {
  const seen = new Set<string>();
  const out: District[] = [];
  for (const f of features) {
    const d = toDistrict(f, stageNames);
    if (!d || seen.has(d.id)) continue;
    seen.add(d.id);
    out.push(d);
  }
  return out.sort((x, y) => x.gu.localeCompare(y.gu, "ko") || x.name.localeCompare(y.name, "ko"));
}
