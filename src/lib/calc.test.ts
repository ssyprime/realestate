import { describe, expect, it } from "vitest";
import {
  distanceKm, filterTrades, fmtLong, fmtShort, maxTrade, mean, median, mergeWithinRadius,
  monthly, monthsBefore, nearbyLawds, rank, recentOfferings, summarize,
} from "./calc";
import type { Bundle, Complex, TradeTuple } from "./types";

const cx = (name: string, lat: number | null = 37.6, lng: number | null = 127.03): Complex => ({
  name, umd: "종암동", jibun: "1", buildYear: "2005", lat, lng, geo: lat === null ? "failed" : "exact",
});

describe("dates", () => {
  it("months before with month-end clamp", () => {
    expect(monthsBefore(20261212, 6)).toBe(20260612);
    expect(monthsBefore(20260331, 1)).toBe(20260228);
    expect(monthsBefore(20260115, 12)).toBe(20250115);
  });
});

describe("stats", () => {
  it("median / mean", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(mean([1, 2])).toBe(2);
  });
  it("max trade tie-breaks by date then floor", () => {
    const ts: TradeTuple[] = [[0, 20260101, 5900, 3, 100], [1, 20260201, 5900, 2, 100], [2, 20260201, 5900, 9, 100]];
    expect(maxTrade(ts)?.complexIndex).toBe(2);
  });
  it("band filter is [lo, hi)", () => {
    const ts: TradeTuple[] = [[0, 20260601, 5799, 1, 1], [0, 20260601, 5800, 1, 1], [0, 20260601, 5999, 1, 1], [0, 20260601, 6000, 1, 1]];
    expect(filterTrades(ts, "59", 20260101).length).toBe(2);
  });
});

describe("summarize + rank", () => {
  const complexes = [cx("가"), cx("나"), cx("다")];
  const trades: TradeTuple[] = [
    [0, 20261101, 5900, 5, 90000], [0, 20261102, 5900, 6, 100000],
    [1, 20261103, 5950, 7, 95000], [1, 20261104, 5950, 8, 95000], [1, 20261105, 5950, 9, 95000],
    [2, 20250101, 5900, 1, 200000], // 기간 밖
  ];
  const s = summarize(complexes, trades, "59", 20261212, 6);
  it("counts only window", () => {
    expect(s.count).toBe(5);
    expect(s.stats.length).toBe(2);
    expect(s.max?.amount).toBe(100000);
  });
  it("rank by median then count", () => {
    expect(rank(s.stats, "median").map((x) => x.name)).toEqual(["나", "가"]);
    expect(rank(s.stats, "max").map((x) => x.name)).toEqual(["가", "나"]);
    expect(rank(s.stats, "count", 3).map((x) => x.name)).toEqual(["나"]);
  });
});

describe("geo", () => {
  it("haversine ≈ 1.11km per 0.01 lat", () => {
    expect(distanceKm(37.6, 127, 37.61, 127)).toBeCloseTo(1.112, 2);
  });
  it("nearby lawds include base first", () => {
    const regions = [
      { lawd: "A", sido: "", sgg: "", umds: [], c: [37.6, 127] as [number, number], r: 3, hasBundle: true },
      { lawd: "B", sido: "", sgg: "", umds: [], c: [37.65, 127] as [number, number], r: 3, hasBundle: true },
      { lawd: "C", sido: "", sgg: "", umds: [], c: [38.5, 127] as [number, number], r: 3, hasBundle: true },
    ];
    expect(nearbyLawds(regions, "A", [37.6, 127], 5)).toEqual(["A", "B"]);
  });
  it("merge keeps only complexes in radius and remaps indices", () => {
    const b: Bundle = {
      v: 1, meta: { lawd: "A", sido: "", sgg: "가구", asof: "", generatedAt: "", tradeMin: null, tradeMax: null },
      complexes: [cx("near", 37.6, 127), cx("far", 37.8, 127), cx("nogeo", null, null)],
      trades: [[1, 20260101, 5900, 1, 1], [0, 20260102, 5900, 1, 2], [2, 20260103, 5900, 1, 3]],
      offerings: [], umdGeo: {},
    };
    const m = mergeWithinRadius([b], [37.6, 127], 3);
    expect(m.complexes.map((c) => c.name)).toEqual(["near"]);
    expect(m.trades).toEqual([[0, 20260102, 5900, 1, 2]]);
    expect(m.skipped).toEqual({ complexes: 1, trades: 1 });
  });
});

describe("monthly / offerings / format", () => {
  it("12 buckets ending at asof month", () => {
    const pts = monthly([[0, 20261205, 5900, 1, 10], [0, 20251205, 5900, 1, 10]], "59", 20261212);
    expect(pts.length).toBe(12);
    expect(pts[11]).toMatchObject({ ym: "202612", count: 1 });
    expect(pts[0].ym).toBe("202601");
  });
  it("offerings within years, newest first", () => {
    const o = (noticeDate: string, name: string) => ({ noticeDate, name } as never);
    const r = recentOfferings([o("2023-01-01", "old"), o("2026-01-01", "b"), o("2026-05-01", "a")], 20261212, 3);
    expect(r.map((x: { name: string }) => x.name)).toEqual(["a", "b"]);
  });
  it("format", () => {
    expect(fmtShort(9500)).toBe("9,500만");
    expect(fmtShort(99700)).toBe("9.97억");
    expect(fmtShort(164000)).toBe("16.4억");
    expect(fmtLong(99700)).toBe("9억 9,700만");
    expect(fmtLong(100000)).toBe("10억");
  });
});
