import { describe, expect, it } from "vitest";
import { DEFAULT_INPUT, calculate, claimCheck, compareModes, realizedAdr, sensitivity } from "./calc";

const base = { ...DEFAULT_INPUT, purchasePrice: 4_200_000_000, rooms: 41, adrWeekday: 72_632, occ: 0.8 };

describe("lodge calc", () => {
  it("평일가를 타입 믹스 × 주말 할증으로 실현 ADR 로 바꾼다", () => {
    expect(Math.round(realizedAdr(base))).toBe(96_848);
  });

  it("월매출 = 실현 ADR × 객실 × OCC × 30", () => {
    const r = calculate(base);
    expect(Math.round(r.monthlyRevenue / 10_000)).toBe(9_530);
  });

  it("사업비와 자금 조달", () => {
    const r = calculate({ ...base, brokerRate: 0.005 });
    expect(r.acqTax).toBe(210_000_000);
    expect(r.brokerFee).toBe(21_000_000);
    expect(r.totalProject).toBe(4_431_000_000);
    expect(r.loan).toBe(2_940_000_000);
    expect(r.equity).toBe(1_491_000_000);
    expect(Math.round(r.interest)).toBe(12_250_000);
  });

  it("순이익이 매출 − 운영비 − 이자와 맞고, 손익분기 OCC 에서 순이익 0", () => {
    const r = calculate(base);
    expect(r.monthlyProfit).toBeCloseTo(r.monthlyRevenue - r.opex - r.interest, 3);
    const be = calculate({ ...base, occ: r.breakEvenOcc! });
    expect(Math.abs(be.monthlyProfit)).toBeLessThan(1);
    expect(r.paybackYears).toBeCloseTo(r.equity / r.annualProfit, 6);
  });

  it("월매출 직접 입력이 ADR·OCC 계산보다 우선", () => {
    const r = calculate({ ...base, monthlyRevenueOverride: 90_000_000 });
    expect(r.monthlyRevenue).toBe(90_000_000);
    expect(r.revenueFromInput).toBe(false);
    expect(r.breakEvenOcc).toBeNull();
  });

  it("운영형태 5종 비교: 고정 인건비가 적을수록 순이익이 크다", () => {
    const rows = compareModes(base);
    expect(rows).toHaveLength(5);
    const byMode = Object.fromEntries(rows.map((x) => [x.mode, x.monthlyProfit]));
    expect(byMode.unmannedOwner).toBeGreaterThan(byMode.unmannedOutsourced);
    expect(byMode.ownerManagerDuty).toBeGreaterThan(byMode.ownerManager);
  });

  it("민감도 표는 OCC·ADR 이 오를수록 순이익이 오른다", () => {
    const t = sensitivity(base, [0.6, 0.8], [-0.1, 0, 0.1]);
    expect(t[1][1]).toBeGreaterThan(t[0][1]);
    expect(t[0][2]).toBeGreaterThan(t[0][0]);
  });

  it("주장 매출 검증: 월 9,000만 · 41실이면 만실 1박 약 7.3만원 필요", () => {
    const c = claimCheck(90_000_000, 41, 72_632);
    expect(Math.round(c.requiredAdrAtFull)).toBe(73_171);
    expect(c.verdict).toBe("불가능에 가까움");
    expect(claimCheck(60_000_000, 41, 96_848).verdict).toBe("여유");
  });
});
