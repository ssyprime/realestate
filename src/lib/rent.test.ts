import { describe, expect, it } from "vitest";
import { acqTaxPct, areaTypes, complexGap, matchSignal, scenarios, signals, signalTone } from "./rent";
import type { RentTuple, TradeTuple } from "./types";

const T = (i: number, ymd: number, area100: number, amount: number, floor = 5): TradeTuple => [i, ymd, area100, floor, amount];
const R = (i: number, ymd: number, area100: number, deposit: number, monthly = 0, renew: 0 | 1 = 0): RentTuple => [i, ymd, area100, 5, deposit, monthly, renew];

describe("areaTypes", () => {
  it("groups areas within 1㎡ and picks the most common", () => {
    expect(areaTypes([8497, 8499, 8499, 5994, 11480])).toEqual([5994, 8499, 11480]);
  });
});

describe("complexGap", () => {
  it("computes gap and ratio per type, excluding renewals and wolse from jeonse", () => {
    const trades = [T(0, 20261101, 8499, 100000), T(0, 20261001, 8499, 90000), T(1, 20261101, 8600, 80000), T(0, 20241001, 8499, 50000)];
    const rents = [R(0, 20261101, 8499, 60000), R(0, 20261102, 8499, 40000, 0, 1), R(0, 20261103, 8499, 10000, 200)];
    const g = complexGap(0, trades, rents, 20261210, 12);
    expect(g.types).toHaveLength(1);
    const row = g.types[0];
    expect(row.sale.median).toBe(95000);
    expect(row.sale.top3[0][0]).toBe(100000);
    expect(row.jeonse.median).toBe(60000);
    expect(row.gap).toBe(35000);
    expect(row.ratio).toBeCloseTo(60000 / 95000);
    expect(row.wolse).toEqual({ count: 1, deposit: 10000, monthly: 200 });
    // 유사면적에는 다른 단지 86㎡ 도 들어간다
    expect(g.similar[0].sale.count).toBe(3);
  });
});

describe("acqTaxPct / scenarios", () => {
  it("uses 1-house rates", () => {
    expect(acqTaxPct(50000)).toBe(1.1);
    expect(acqTaxPct(75000)).toBe(2.2);
    expect(acqTaxPct(100000)).toBe(3.3);
  });
  it("computes cash needed and yield", () => {
    const [s] = scenarios(50000, 30000, { deposit: 5000, monthly: 150 }, null, [0]);
    expect(s.tax).toBe(550);
    expect(s.cashJeonse).toBe(20550);
    expect(s.cashWolse).toBe(45550);
    expect(s.yieldPct).toBeCloseTo((150 * 12 * 100) / 45550);
  });
});

describe("signals", () => {
  const trades = [
    T(0, 20250101, 8450, 100000), T(0, 20261201, 8450, 110000), // 신고가
    T(1, 20250101, 8450, 100000), T(1, 20261120, 8450, 85000), // 고점 대비 -15%
    T(2, 20261101, 8450, 50000), // 거래 1건
  ];
  const rents = [R(2, 20261101, 8450, 40000)];
  const s = signals(trades, rents, "84", 20261210, 12);
  it("flags new highs, drops and high jeonse ratio", () => {
    expect(s.get(0)!.newHigh).toBe(true);
    expect(s.get(1)!.fromPeak).toBeCloseTo(-15);
    expect(s.get(2)!.ratio).toBeCloseTo(0.8);
    expect(s.get(2)!.gap).toBe(10000);
    expect([0, 1, 2].map((i) => signalTone(s.get(i)))).toEqual(["high", "drop", "ratio"]);
    expect(matchSignal(s.get(2), "gap", 20000)).toBe(true);
    expect(matchSignal(s.get(0), "gap", 20000)).toBe(false);
  });
});
