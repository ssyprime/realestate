// 정비구역 진행단계: 색 그룹(지도)과 단계 체크 목록(구역 상세)

export type Law = "dojeong" | "binjip";

export interface StageGroup {
  key: string;
  label: string;
  color: string;
  keywords: string[];
}

/** 위에서부터 먼저 걸린 키워드가 이긴다 (예: "관리처분계획인가" → 관리처분) */
export const STAGE_GROUPS: StageGroup[] = [
  { key: "cancel", label: "취소/종료", color: "#6B7280", keywords: ["취소", "중단", "해제", "제외", "철회"] },
  { key: "done", label: "준공/입주", color: "#10B981", keywords: ["준공", "입주", "사용승인", "모집공고 완료"] },
  { key: "build", label: "착공/철거", color: "#DC2626", keywords: ["착공", "이주", "철거"] },
  { key: "mgmt", label: "관리처분", color: "#8B5CF6", keywords: ["관리처분"] },
  {
    key: "permit", label: "사업시행/인허가", color: "#3B82F6",
    keywords: ["사업시행", "사업계획승인", "지구계획승인", "실시계획인가", "건축허가", "인허가", "모집공고"],
  },
  { key: "union", label: "조합설립/추진위", color: "#F59E0B", keywords: ["조합설립", "추진위", "주민합의체", "연번부여"] },
  {
    key: "zone", label: "구역지정/고시", color: "#A855F7",
    keywords: ["구역지정", "구역변경", "지구지정", "관리지역고시", "결정고시", "추진계획승인"],
  },
  { key: "review", label: "심의/검토", color: "#06B6D4", keywords: ["안전진단", "심의", "협상", "건축심의"] },
  {
    key: "plan", label: "계획/입안/대상지", color: "#7DD3FC",
    keywords: [
      "기획완료", "정비계획수립", "활성화계획수립", "추진계획수립", "수립범위 자문", "입안제안", "열람공고", "제안서접수",
      "대상지선정", "후보지선정", "사전자문", "사전검토", "예정지구지정", "마중물사업",
    ],
  },
];
export const UNKNOWN_GROUP: StageGroup = { key: "unknown", label: "단계 미상", color: "#9CA3AF", keywords: [] };

const squash = (s: string) => s.replace(/\s+/g, "");

export function stageGroup(stage: string | null | undefined): StageGroup {
  const s = squash(stage ?? "");
  if (!s) return UNKNOWN_GROUP;
  return STAGE_GROUPS.find((g) => g.keywords.some((k) => s.includes(squash(k)))) ?? UNKNOWN_GROUP;
}

export const STEPS: Record<Law, string[]> = {
  dojeong: [
    "동의서 징구", "후보지 선정", "신속통합기획 수립 완료", "정비구역 지정", "추진위원회 승인",
    "조합설립인가(신탁 사업시행자 지정)", "시공사 선정", "사업시행인가", "감정평가", "분양공고 및 분양신청",
    "관리처분인가", "이주", "철거", "착공", "준공 및 입주",
  ],
  binjip: [
    "대상지 선정", "관리계획 수립", "주민공람", "통합심의", "관리계획 승인 및 고시",
    "조합설립인가(신탁 사업시행자 지정)", "시공사 선정", "감정평가", "분양공고 및 분양신청",
    "사업시행인가(관리처분인가 통합)", "이주", "철거", "착공", "준공 및 입주",
  ],
};

export const LAW_LABEL: Record<Law, string> = { dojeong: "도정법", binjip: "빈집법" };

/** 원본 진행단계 문자열 → 단계 번호(1부터). 모르면 null */
const INDEX: Record<Law, [number, string[]][]> = {
  dojeong: [
    [2, ["후보지선정", "대상지선정", "예정지구지정"]],
    [3, ["기획완료", "수립범위자문"]],
    [4, ["구역지정", "지구지정", "정비계획수립", "관리지역고시", "지구계획승인", "사업계획승인", "입안제안", "사전검토", "사전자문", "주민합의체구성", "설계공모완료"]],
    [5, ["추진위구성", "조합설립추진중", "조합설립인가추진중", "연번부여"]],
    [6, ["조합설립인가"]],
    [8, ["사업시행인가", "사업시행계획인가", "건축심의", "건축허가", "위원회심의"]],
    [10, ["입주자모집공고"]],
    [11, ["관리처분계획인가", "관리처분인가"]],
    [14, ["착공"]],
    [15, ["준공", "입주", "사용승인"]],
  ],
  binjip: [
    [1, ["대상지선정", "후보지선정", "예정지구지정"]],
    [2, ["기획완료", "정비계획수립", "수립범위자문", "사전검토", "사전자문", "입안제안", "설계공모완료"]],
    [4, ["위원회심의", "건축심의", "건축허가"]],
    [5, ["관리지역고시", "구역지정", "지구지정", "지구계획승인", "사업계획승인", "주민합의체구성"]],
    [6, ["추진위구성", "조합설립추진중", "조합설립인가추진중", "연번부여", "조합설립인가"]],
    [9, ["입주자모집공고"]],
    [10, ["사업시행인가", "사업시행계획인가", "관리처분계획인가", "관리처분인가"]],
    [13, ["착공"]],
    [14, ["준공", "입주", "사용승인"]],
  ],
};

export function stageIndex(stage: string | null | undefined, law: Law): number | null {
  const s = squash((stage ?? "").replace(/\(.*?\)/g, ""));
  if (!s) return null;
  // 긴 키워드 먼저: "조합설립인가추진중"이 "조합설립인가"보다 먼저 걸리게
  const pairs = INDEX[law].flatMap(([i, ks]) => ks.map((k) => [i, k] as const)).sort((a, b) => b[1].length - a[1].length);
  for (const [i, k] of pairs) if (s.includes(k)) return i;
  return null;
}
