// 재개발 매물 분담금·수익 계산 (단위: 원)

export interface ProfitInput {
  salePrice: number; // 매가
  officialPrice?: number | null; // 공시가
  appraisal?: number | null; // 감정가 (없으면 공시가 × 보정계수)
  appraisalFactor?: number; // 보정계수, 기본 1.8
  ratioPct?: number | null; // 비례율 %, 기본 100
  memberPrice?: number | null; // 조합원 분양가
  extraContribution?: number | null; // 추가분담금
  deposit?: number | null; // 전세보증금(또는 대출)
  expectedValue?: number | null; // 예상시세 (입주 후)
  // 세후 가정
  relocationLoanPct?: number; // 이주비 대출 비율 (감정가 대비) 기본 40
  acquisitionTaxPct?: number; // 취득세율 기본 1.1
  relocationRatePct?: number; // 이주비 금리 기본 5
  holdYears?: number; // 보유 기간 기본 5
  capitalGainsTaxPct?: number; // 양도세율 기본 30
}

export interface ProfitResult {
  appraisal: number | null;
  appraisalEstimated: boolean;
  rightsValue: number | null; // 권리가액
  contribution: number | null; // 분담금
  premium: number | null; // 프리미엄
  cashIn: number; // 실투자금
  totalCost: number | null; // 총투자금
  profit: number | null; // 예상수익
  roiPct: number | null;
  after: null | {
    relocationLoan: number;
    acquisitionTax: number;
    relocationInterest: number;
    totalCost: number;
    gain: number;
    tax: number;
    net: number;
    netRoiPct: number | null;
  };
}

const n = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function computeProfit(i: ProfitInput): ProfitResult {
  const sale = i.salePrice;
  let appraisal = n(i.appraisal);
  let estimated = false;
  if (appraisal === null && n(i.officialPrice) !== null) {
    appraisal = Math.round(i.officialPrice! * (i.appraisalFactor ?? 1.8));
    estimated = true;
  }
  const ratio = n(i.ratioPct) ?? 100;
  const rightsValue = appraisal === null ? null : Math.round((appraisal * ratio) / 100);
  const member = n(i.memberPrice);
  const contribution = rightsValue !== null && member !== null ? member - rightsValue : null;
  const premium = rightsValue !== null ? sale - rightsValue : null;
  const cashIn = sale - (n(i.deposit) ?? 0);
  const totalCost = contribution !== null ? sale + contribution + (n(i.extraContribution) ?? 0) : null;
  const expected = n(i.expectedValue);
  const profit = expected !== null && totalCost !== null ? expected - totalCost : null;
  const roiPct = profit !== null && cashIn > 0 ? Math.round((profit / cashIn) * 1000) / 10 : null;

  let after: ProfitResult["after"] = null;
  if (totalCost !== null && expected !== null && appraisal !== null) {
    const relocationLoan = Math.round((appraisal * (i.relocationLoanPct ?? 40)) / 100);
    const acquisitionTax = Math.round((sale * (i.acquisitionTaxPct ?? 1.1)) / 100);
    const relocationInterest = Math.round((relocationLoan * (i.relocationRatePct ?? 5)) / 100 * (i.holdYears ?? 5));
    const allIn = totalCost + acquisitionTax + relocationInterest;
    const gain = expected - allIn;
    const tax = Math.max(0, Math.round((gain * (i.capitalGainsTaxPct ?? 30)) / 100));
    const net = gain - tax;
    after = {
      relocationLoan, acquisitionTax, relocationInterest, totalCost: allIn, gain, tax, net,
      netRoiPct: cashIn > 0 ? Math.round((net / cashIn) * 1000) / 10 : null,
    };
  }
  return { appraisal, appraisalEstimated: estimated, rightsValue, contribution, premium, cashIn, totalCost, profit, roiPct, after };
}
