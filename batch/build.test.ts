import { describe, expect, it } from "vitest";
import { attachRents, buildBundle, regionEntry, umdFromAddress } from "./build";
import type { RawRent, RawTrade } from "./molit";
import type { Complex } from "../src/lib/types";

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

const rent = (aptNm: string, umdNm: string, jibun: string, deposit: number, monthlyRent = 0): RawRent => ({
  aptNm, umdNm, jibun, buildYear: "2005", area100: 5990, ymd: 20261105, floor: 4, deposit, monthlyRent,
});
const cplx = (name: string, umd: string, jibun: string): Complex => ({ name, umd, jibun, buildYear: null, lat: null, lng: null, geo: "failed" });

describe("attachRents", () => {
  it("matches by 동+지번+이름, then by 동+지번 when only one complex is on that lot", () => {
    const complexes = [cplx("래미안", "종암동", "12"), cplx("푸르지오", "종암동", "30"), cplx("A동", "길음동", "7"), cplx("B동", "길음동", "7")];
    const { rents, unmatched } = attachRents(complexes, [
      rent("래미안", "종암동", "12", 50000),
      rent("푸르지오(1단지)", "종암동", "30", 40000, 100), // 이름이 달라도 지번에 단지가 하나뿐
      rent("B동", "길음동", "7", 30000), // 같은 지번에 둘: 이름으로만
      rent("C동", "길음동", "7", 1), // 같은 지번에 둘인데 이름이 없음 → 버림
      rent("없는단지", "하월곡동", "1", 1),
      rent("래미안", "종암동", "", 1), // 지번 없음 → 버림
    ]);
    expect(rents).toEqual([
      [0, 20261105, 5990, 4, 50000, 0],
      [1, 20261105, 5990, 4, 40000, 100],
      [3, 20261105, 5990, 4, 30000, 0],
    ]);
    expect(unmatched).toBe(3);
  });

  it("buildBundle adds rents only when rent data was given", async () => {
    const region = { lawd: "11290", sido: "서울특별시", sgg: "성북구" };
    const trades = [t("A", "가", 20261102, 90000)];
    const without = await buildBundle(region, trades, [], null, "2026-12-12", "now");
    expect("rents" in without).toBe(false);
    const withRents = await buildBundle(region, trades, [], null, "2026-12-12", "now", [rent("가", "종암동", "1", 60000)]);
    expect(withRents.rents).toEqual([[0, 20261105, 5990, 4, 60000, 0]]);
    const empty = await buildBundle(region, trades, [], null, "2026-12-12", "now", []);
    expect(empty.rents).toEqual([]);
  });
});
