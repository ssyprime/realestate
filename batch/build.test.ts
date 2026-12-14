import { describe, expect, it } from "vitest";
import { buildBundle, regionEntry, umdFromAddress } from "./build";
import type { RawTrade } from "./molit";

const t = (aptSeq: string, aptNm: string, ymd: number, amount: number): RawTrade => ({
  aptSeq, aptNm, umdNm: "종암동", jibun: "1", buildYear: "2005", area100: 5990, ymd, floor: 3, amount,
});

describe("buildBundle", () => {
  it("groups trades by complex and geocodes once per complex", async () => {
    const calls: string[] = [];
    const geo = async (a: string) => (calls.push(a), { lat: 37.6, lng: 127.03, grade: "exact" as const });
    const b = await buildBundle(
      { lawd: "11290", sido: "서울특별시", sgg: "성북구" },
      [t("A", "가", 20261102, 2), t("B", "나", 20261101, 1), t("A", "가", 20261103, 3)],
      [], geo, "2026-12-12", "now",
    );
    expect(b.complexes.map((c) => c.name)).toEqual(["가", "나"]);
    expect(b.trades.map((x) => x[1])).toEqual([20261101, 20261102, 20261103]);
    expect(calls).toEqual(["서울특별시 성북구 종암동 1", "서울특별시 성북구 종암동 1"]);
    expect(b.umdGeo["종암동"]).toEqual([37.6, 127.03]);
    expect(regionEntry({ lawd: "11290", sido: "서울특별시", sgg: "성북구" }, b)).toMatchObject({ c: [37.6, 127.03], r: 0, hasBundle: true, umds: ["종암동"] });
  });
  it("extracts umd from offering address", () => {
    expect(umdFromAddress("서울특별시 성북구 장위동 25-55번지 일대", "성북구")).toBe("장위동");
    expect(umdFromAddress("경기도 화성시 동탄구 오산동 1", "동탄구")).toBe("오산동");
  });
});

describe("matchRents", () => {
  it("matches by aptSeq, then 동+지번+이름, then a unique 동+지번", async () => {
    const { matchRents } = await import("./build");
    const complexes = [
      { name: "래미안", umd: "종암동", jibun: "1", buildYear: null, lat: null, lng: null, geo: "failed" as const },
      { name: "푸르지오", umd: "종암동", jibun: "2", buildYear: null, lat: null, lng: null, geo: "failed" as const },
    ];
    const index = new Map([["A", 0], ["B", 1]]);
    const r = (aptSeq: string, aptNm: string, jibun: string, ymd: number) => ({
      aptSeq, aptNm, umdNm: "종암동", jibun, area100: 8400, ymd, floor: 3, deposit: 50000, monthly: 0, renew: false,
    });
    const out = matchRents(complexes, index, [r("A", "x", "9", 3), r("", "래미안 아파트", "1", 2), r("", "다른이름", "2", 1), r("", "없음", "7", 4)]);
    expect(out.map((x) => [x[0], x[1]])).toEqual([[1, 1], [0, 2], [0, 3]]);
  });
});
