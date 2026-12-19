// 구역 하나의 임장 기록 (R2 에 JSON 으로 저장)

export interface UnitPlan {
  type: string; // 평형·타입 (예: 59A)
  memberPrice: number | null; // 조합원 분양가 (만원)
  expected: number | null; // 입주 후 예상시세 (만원)
}

export interface Property {
  address: string;
  kind: string; // 빌라·단독·상가 등
  areaSqm: number | null;
  landSqm: number | null;
  salePrice: number | null; // 만원
  jeonse: number | null; // 만원
  officialPrice: number | null; // 공시가 만원
  appraisal: number | null; // 감정가 만원
  plan: string; // 신청 평형
  verdict: "" | "좋음" | "보통" | "안좋음";
  memo: string;
}

export interface Note {
  name: string;
  gu: string;
  fav: boolean;
  visitedAt: string;
  step: number | null; // 내가 확인한 단계
  rightsDate: string; // 권리산정기준일
  owners: number | null; // 토지등소유자
  consentPct: number | null; // 동의율
  households: number | null; // 예상 세대수
  ratioPct: number | null; // 비례율
  reason: string; // 선정 이유
  interviews: string; // 중개사 인터뷰
  conclusion: string; // 임장 결론·질문
  links: string; // 참고자료 링크 (줄바꿈)
  plans: UnitPlan[];
  properties: Property[];
  updatedAt?: string;
}

export const emptyNote = (name: string, gu: string): Note => ({
  name, gu, fav: false, visitedAt: "", step: null, rightsDate: "", owners: null, consentPct: null, households: null, ratioPct: null,
  reason: "", interviews: "", conclusion: "", links: "", plans: [], properties: [],
});

export const emptyProperty = (): Property => ({
  address: "", kind: "빌라", areaSqm: null, landSqm: null, salePrice: null, jeonse: null, officialPrice: null, appraisal: null, plan: "", verdict: "", memo: "",
});
