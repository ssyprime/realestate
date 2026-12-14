import { describe, expect, it } from "vitest";
import type { Bundle, WeeklyEntry } from "../src/lib/types";
import type { RawTrade } from "./molit";
import { mergeWeekly, newlySeen, weeklyEntries } from "./weekly";

const t = (aptSeq: string, ymd: number, amount: number, area100 = 8450): RawTrade => ({
  aptSeq, aptNm: aptSeq, umdNm: "종암동", jibun: "1", buildYear: null, area100, ymd, floor: 3, amount,
});

describe("newlySeen", () => {
  it("returns rows not in the old list, counting duplicates", () => {
    const a = t("A", 20261101, 1), b = t("A", 20261101, 1), c = t("B", 20261102, 2);
    expect(newlySeen([a], [a, b, c])).toEqual([b, c]);
    expect(newlySeen([a, c], [a, c])).toEqual([]);
  });
});

describe("weeklyEntries", () => {
  it("attaches previous max and last trade of the same type", () => {
    const old1 = t("A", 20250101, 100000), old2 = t("A", 20260601, 90000), other = t("A", 20260701, 50000, 5990);
    const fresh = t("A", 20261201, 110000);
    const raw = [old1, old2, other, fresh];
    const bundle = { meta: { lawd: "11290", sgg: "성북구", sido: "서울특별시" }, complexes: [{ name: "A", umd: "종암동", jibun: "1", buildYear: null, lat: 1, lng: 2, geo: "exact" }] } as unknown as Bundle;
    const rents = [{ aptSeq: "A", aptNm: "A", umdNm: "종암동", jibun: "1", area100: 8450, ymd: 20261101, floor: 1, deposit: 60000, monthly: 0, renew: false }];
    const [e] = weeklyEntries([fresh], raw, rents, bundle, "2026-12-14", 20261214);
    expect(e.prevMax).toEqual([100000, 20250101]);
    expect(e.prevLast).toEqual([90000, 20260601]);
    expect(e.jeonse).toBe(60000);
    expect(e.lat).toBe(1);
  });
});

describe("mergeWeekly", () => {
  const e = (lawd: string, seen: string, amount = 1) => ({ lawd, seen, amount }) as WeeklyEntry;
  it("drops old entries and replaces same-day entries of processed regions", () => {
    const prev = [e("1", "2026-11-20"), e("1", "2026-12-10"), e("1", "2026-12-14"), e("2", "2026-12-14")];
    const out = mergeWeekly(prev, [e("1", "2026-12-14", 5)], new Set(["1"]), "2026-12-14");
    expect(out.map((x) => `${x.lawd}${x.seen}${x.amount}`)).toEqual(["12026-12-145", "22026-12-141", "12026-12-101"]);
  });
});

describe("R-ONE helpers", () => {
  it("picks the index table and groups rows by region", async () => {
    const { pickTable, toSeries } = await import("./rone");
    const list = [{ STATBL_ID: "a", STATBL_NM: "(주) 매매가격변동률" }, { STATBL_ID: "b", STATBL_NM: "(주) 매매가격지수" }];
    expect(pickTable(list, ["a", "b"]).id).toBe("b");
    const rows = [
      { CLS_FULLNM: "서울>강북지역>성북구", WRTTIME_IDTFR_ID: "202650", DTA_VAL: "101.2", ITM_NM: "지수" },
      { CLS_FULLNM: "서울>강북지역>성북구", WRTTIME_IDTFR_ID: "202649", DTA_VAL: "101.0", ITM_NM: "지수" },
      { CLS_FULLNM: "부산>해운대구", WRTTIME_IDTFR_ID: "202650", DTA_VAL: "99", ITM_NM: "지수" },
      { CLS_FULLNM: "전국", WRTTIME_IDTFR_ID: "202650", DTA_VAL: "100", ITM_NM: "지수" },
    ];
    expect(toSeries(rows)).toEqual([
      { name: "서울>강북지역>성북구", points: [["202649", 101.0], ["202650", 101.2]] },
      { name: "전국", points: [["202650", 100]] },
    ]);
  });
});
