// 숙박업(모텔·호텔) 매입 수익 계산. 화면과 테스트가 같이 쓴다.
// 금액 단위: 원. 비율: 0~1 소수.

export type OpsMode = "staffed" | "ownerManager" | "ownerManagerDuty" | "unmannedOutsourced" | "unmannedOwner";

export const OPS_MODES: { id: OpsMode; label: string; note: string }[] = [
  { id: "staffed", label: "유인 운영 (투자자 무노동)", note: "점장 + 당번 2 + 캐셔 (4대보험 포함 추정)" },
  { id: "ownerManager", label: "사장이 지배인", note: "당번 2 + 캐셔" },
  { id: "ownerManagerDuty", label: "사장 지배인 + 당번 1", note: "당번 1 + 캐셔" },
  { id: "unmannedOutsourced", label: "무인 · 위탁 운영", note: "위탁 정액" },
  { id: "unmannedOwner", label: "무인 · 주인 현장 운영", note: "관제 정액" },
];

export interface CalcInput {
  purchasePrice: number; // 매입가
  rooms: number;
  /** 평일 스탠다드 1박 요금 */
  adrWeekday: number;
  /** 숙박 가동률 */
  occ: number;
  /** 대실 1회 요금과 객실당 하루 대실 회전 (없으면 0) */
  adrDaySpot: number;
  daySpotTurns: number;
  /** 평일가 → 실현 ADR 보정 (객실 타입 믹스, 주말 할증) */
  typeMixFactor: number;
  weekendFactor: number;
  /** 직접 아는 월매출이 있으면 ADR·OCC 대신 사용 */
  monthlyRevenueOverride?: number;
  constructionPerRoom: number;
  acqTaxRate: number;
  brokerRate: number;
  ltv: number;
  interestRate: number;
  /** 매출 비례 비용 */
  utilitiesRate: number; // 공과금·비품·세탁
  cleaningRate: number;
  extraLaborRate: number; // 파출·시재·복리후생
  otaRate: number;
  /** 월 고정 비용 */
  adCost: number;
  otherFixed: number;
  mode: OpsMode;
  /** 운영형태별 월 인건비/위탁비 */
  staff: Record<OpsMode, number>;
}

export const DEFAULT_STAFF: Record<OpsMode, number> = {
  staffed: 12_500_000,
  ownerManager: 7_500_000,
  ownerManagerDuty: 4_500_000,
  unmannedOutsourced: 11_000_000,
  unmannedOwner: 5_000_000,
};

export const DEFAULT_INPUT: CalcInput = {
  purchasePrice: 4_200_000_000,
  rooms: 41,
  adrWeekday: 70_000,
  occ: 0.75,
  adrDaySpot: 0,
  daySpotTurns: 0,
  typeMixFactor: 1.13,
  weekendFactor: 1.18,
  constructionPerRoom: 0,
  acqTaxRate: 0.05,
  brokerRate: 0.009,
  ltv: 0.7,
  interestRate: 0.05,
  utilitiesRate: 0.187,
  cleaningRate: 0.1,
  extraLaborRate: 0.028,
  otaRate: 0.06,
  adCost: 4_400_000,
  otherFixed: 0,
  mode: "unmannedOutsourced",
  staff: DEFAULT_STAFF,
};

export const DAYS_PER_MONTH = 30;

export interface CostLine { label: string; monthly: number; note: string }

export interface CalcResult {
  realizedAdr: number;
  monthlyRevenue: number;
  revenueFromInput: boolean; // false 면 override 사용
  totalProject: number;
  acqTax: number;
  brokerFee: number;
  construction: number;
  loan: number;
  equity: number;
  costs: CostLine[];
  opex: number; // 이자 제외 운영 지출
  interest: number;
  monthlyProfit: number;
  annualProfit: number;
  roe: number; // 연 순이익 / 자기자본
  roi: number; // 연 순이익 / 총사업비
  paybackYears: number | null;
  /** 순이익 0 이 되는 숙박 OCC (대실 매출은 그대로 둔다). 1 넘으면 손익분기 불가 */
  breakEvenOcc: number | null;
  variableRate: number;
  fixedMonthly: number;
}

export function realizedAdr(i: Pick<CalcInput, "adrWeekday" | "typeMixFactor" | "weekendFactor">): number {
  return i.adrWeekday * i.typeMixFactor * i.weekendFactor;
}

export function stayRevenue(i: CalcInput, occ = i.occ): number {
  return realizedAdr(i) * i.rooms * occ * DAYS_PER_MONTH;
}

export function daySpotRevenue(i: CalcInput): number {
  return i.adrDaySpot * i.daySpotTurns * i.rooms * DAYS_PER_MONTH;
}

export function variableRate(i: CalcInput): number {
  return i.utilitiesRate + i.cleaningRate + i.extraLaborRate + i.otaRate;
}

export function calculate(i: CalcInput): CalcResult {
  const adr = realizedAdr(i);
  const override = i.monthlyRevenueOverride && i.monthlyRevenueOverride > 0 ? i.monthlyRevenueOverride : undefined;
  const revenue = override ?? stayRevenue(i) + daySpotRevenue(i);

  const acqTax = i.purchasePrice * i.acqTaxRate;
  const brokerFee = i.purchasePrice * i.brokerRate;
  const construction = i.constructionPerRoom * i.rooms;
  const totalProject = i.purchasePrice + acqTax + brokerFee + construction;
  const loan = i.purchasePrice * i.ltv;
  const equity = totalProject - loan;

  const staff = i.staff[i.mode];
  const costs: CostLine[] = [
    { label: "인건비·운영 위탁", monthly: staff, note: OPS_MODES.find((m) => m.id === i.mode)!.note },
    { label: "청소", monthly: revenue * i.cleaningRate, note: pct(i.cleaningRate) },
    { label: "파출·시재·복리후생", monthly: revenue * i.extraLaborRate, note: pct(i.extraLaborRate) },
    { label: "공과금·비품·세탁", monthly: revenue * i.utilitiesRate, note: pct(i.utilitiesRate) },
    { label: "예약 수수료(OTA)", monthly: revenue * i.otaRate, note: pct(i.otaRate) },
    { label: "광고비", monthly: i.adCost, note: "고정" },
  ];
  if (i.otherFixed) costs.push({ label: "기타 고정비", monthly: i.otherFixed, note: "고정" });
  const opex = costs.reduce((s, c) => s + c.monthly, 0);
  const interest = (loan * i.interestRate) / 12;
  const monthlyProfit = revenue - opex - interest;
  const annualProfit = monthlyProfit * 12;

  const vRate = variableRate(i);
  const fixedMonthly = staff + i.adCost + i.otherFixed;
  // 손익분기: (stay(occ) + spot) × (1 − v) = fixed + interest
  const perOcc = adr * i.rooms * DAYS_PER_MONTH * (1 - vRate);
  const need = fixedMonthly + interest - daySpotRevenue(i) * (1 - vRate);
  const breakEvenOcc = override || perOcc <= 0 ? null : Math.max(0, need / perOcc);

  return {
    realizedAdr: adr,
    monthlyRevenue: revenue,
    revenueFromInput: !override,
    totalProject,
    acqTax,
    brokerFee,
    construction,
    loan,
    equity,
    costs,
    opex,
    interest,
    monthlyProfit,
    annualProfit,
    roe: equity > 0 ? annualProfit / equity : 0,
    roi: totalProject > 0 ? annualProfit / totalProject : 0,
    paybackYears: annualProfit > 0 && equity > 0 ? equity / annualProfit : null,
    breakEvenOcc,
    variableRate: vRate,
    fixedMonthly,
  };
}

/** 운영형태 5종을 같은 조건으로 비교 */
export function compareModes(i: CalcInput): { mode: OpsMode; label: string; monthlyProfit: number; roe: number }[] {
  return OPS_MODES.map((m) => {
    const r = calculate({ ...i, mode: m.id });
    return { mode: m.id, label: m.label, monthlyProfit: r.monthlyProfit, roe: r.roe };
  });
}

/** 민감도: OCC(행) × 평일 ADR 변화(열) 별 월 순이익 */
export function sensitivity(i: CalcInput, occs: number[], adrDeltas: number[]): number[][] {
  return occs.map((occ) =>
    adrDeltas.map((d) => calculate({ ...i, monthlyRevenueOverride: undefined, occ, adrWeekday: i.adrWeekday * (1 + d) }).monthlyProfit),
  );
}

/**
 * 매도인이 말한 월매출이 성립하려면 365일 만실 기준 1박 얼마가 필요한지.
 * 확인된 실현 ADR 과 비교해 "빠듯함/여유" 를 판단하는 근거로 쓴다.
 */
export function claimCheck(claimedMonthly: number, rooms: number, adr: number) {
  const requiredAdrAtFull = claimedMonthly / (rooms * DAYS_PER_MONTH);
  const impliedOcc = adr > 0 ? requiredAdrAtFull / adr : Infinity;
  const verdict = impliedOcc > 1 ? "불가능에 가까움" : impliedOcc > 0.9 ? "빠듯함" : impliedOcc > 0.7 ? "가능" : "여유";
  return { requiredAdrAtFull, impliedOcc, verdict };
}

function pct(x: number): string {
  return `${Math.round(x * 1000) / 10}%`;
}
