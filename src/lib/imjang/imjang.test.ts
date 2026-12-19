import { describe, expect, it } from "vitest";
import { stageGroup, stageIndex } from "./stage";
import { computeProfit } from "./profit";
import { parsePage } from "./trades";
import { toDistricts } from "./districts";

describe("stage", () => {
  it("먼저 걸린 그룹이 이긴다", () => {
    expect(stageGroup("관리처분계획인가").key).toBe("mgmt");
    expect(stageGroup("조합설립인가").key).toBe("union");
    expect(stageGroup("구역 지정").key).toBe("zone");
    expect(stageGroup("정비구역 해제").key).toBe("cancel");
    expect(stageGroup("").key).toBe("unknown");
  });
  it("단계 번호", () => {
    expect(stageIndex("조합설립인가", "dojeong")).toBe(6);
    expect(stageIndex("조합설립인가 추진중(연번부여)", "dojeong")).toBe(5);
    expect(stageIndex("관리처분계획인가", "dojeong")).toBe(11);
    expect(stageIndex("관리처분계획인가", "binjip")).toBe(10);
    expect(stageIndex("무엇", "dojeong")).toBeNull();
  });
});

describe("profit", () => {
  it("감정가 추정·분담금·수익", () => {
    const r = computeProfit({ salePrice: 670_000_000, officialPrice: 100_000_000, ratioPct: 110, memberPrice: 500_000_000, deposit: 100_000_000, expectedValue: 1_500_000_000 });
    expect(r.appraisal).toBe(180_000_000);
    expect(r.appraisalEstimated).toBe(true);
    expect(r.rightsValue).toBe(198_000_000);
    expect(r.contribution).toBe(302_000_000);
    expect(r.premium).toBe(472_000_000);
    expect(r.cashIn).toBe(570_000_000);
    expect(r.totalCost).toBe(972_000_000);
    expect(r.profit).toBe(528_000_000);
    expect(r.after!.acquisitionTax).toBe(7_370_000);
    expect(r.after!.tax).toBeGreaterThan(0);
  });
  it("값이 모자라면 null", () => {
    const r = computeProfit({ salePrice: 500_000_000 });
    expect(r.rightsValue).toBeNull();
    expect(r.profit).toBeNull();
    expect(r.after).toBeNull();
  });
});

describe("trades", () => {
  it("연립다세대 한 건, 해제 거래 제외", () => {
    const doc = { response: { header: { resultCode: "000" }, body: { totalCount: "2", items: { item: [
      { mhouseNm: "OO빌라", umdNm: "상도동", jibun: "279-80", excluUseAr: "33.0", landAr: "24", floor: "2", buildYear: "1986", dealYear: "2026", dealMonth: "11", dealDay: "3", dealAmount: "67,000" },
      { mhouseNm: "X", dealYear: "2026", dealMonth: "11", dealDay: "4", dealAmount: "1", cdealType: "O" },
    ] } } } };
    const p = parsePage("rh", doc);
    expect(p.error).toBeNull();
    expect(p.deals).toHaveLength(1);
    expect(p.deals[0]).toMatchObject({ name: "OO빌라", land: 24, price: 67000, date: "2026-11-03" });
  });
  it("오류 코드", () => {
    expect(parsePage("apt", { OpenAPI_ServiceResponse: { cmmMsgHeader: { returnReasonCode: "30", returnAuthMsg: "SERVICE KEY IS NOT REGISTERED ERROR." } } }).error).toMatch(/^30/);
  });
});

describe("districts", () => {
  it("ArcGIS 피처 → 구역", () => {
    const ds = toDistricts([
      { attributes: { DGM_NM: "사당동 419-1 일대", SIGNGU_SE: "11590", ATRB_SE: "BZ101", PROPEL_CD: "PP0101", PRESENT_SN: "A1", DGM_AR: 12345.6 }, geometry: { rings: [[[126.98, 37.48], [126.99, 37.48], [126.99, 37.49], [126.98, 37.48]]] } },
      { attributes: { PRESENT_SN: "A1" }, geometry: { rings: [[[1, 1], [2, 2], [3, 3]]] } },
      { attributes: { PRESENT_SN: "B" }, geometry: { rings: [] } },
    ]);
    expect(ds).toHaveLength(1);
    expect(ds[0]).toMatchObject({ gu: "동작구", law: "dojeong", stage: "대상지선정", group: "plan", step: 2, kind: "신속통합기획", category: "BZ100", areaSqm: 12346 });
    expect(ds[0].rings[0][0]).toEqual([37.48, 126.98]);
    const moa = toDistricts([{ attributes: { ATRB_SE: "BZ202", PROPEL_CD: "PP1804", OBJECTID: 9 }, geometry: { rings: [[[1, 1], [2, 2], [3, 1]]] } }]);
    expect(moa[0]).toMatchObject({ id: "O9", law: "binjip", category: "BZ200", stage: "단계 미상(PP1804)", group: "unknown" });
  });
});
