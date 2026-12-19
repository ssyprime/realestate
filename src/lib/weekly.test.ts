import { describe, expect, it } from "vitest";
import type { IndexSeries, WeeklyEntry } from "./types";
import { matchIndex, rankWeekly, recentEntries } from "./weekly";

const e = (name: string, amount: number, prevLast: number | null, prevMax: number | null, sido = "서울특별시", seen = "2026-12-14"): WeeklyEntry => ({
  lawd: "11290", sido, sgg: "성북구", name, umd: "종암동", lat: 1, lng: 1, ymd: 20261201, area100: 8450, floor: 3, amount,
  prevLast: prevLast ? [prevLast, 20260101] : null, prevMax: prevMax ? [prevMax, 20250101] : null, jeonse: null, seen,
});

describe("rankWeekly", () => {
  const list = [e("A", 110, 100, 100), e("B", 80, 100, 120), e("C", 200, 190, 250, "경기도"), e("D", 150, null, 140)];
  it("ranks new highs, ups, downs and top amounts", () => {
    expect(rankWeekly(list, "high", "all", null).map((x) => x.name)).toEqual(["A", "D"]);
    expect(rankWeekly(list, "up", "all", null).map((x) => x.name)).toEqual(["A", "C"]);
    expect(rankWeekly(list, "down", "all", null).map((x) => x.name)).toEqual(["B"]);
    expect(rankWeekly(list, "top", "경기", null).map((x) => x.name)).toEqual(["C"]);
  });
  it("keeps only the last 7 days", () => {
    expect(recentEntries([e("A", 1, 1, 1, "서울특별시", "2026-12-07"), e("B", 1, 1, 1, "서울특별시", "2026-12-08")], "2026-12-14").map((x) => x.name)).toEqual(["B"]);
  });
});

describe("matchIndex", () => {
  const s = (name: string): IndexSeries => ({ name, points: [] });
  const series = [s("전국"), s("수도권"), s("서울"), s("서울>강북지역>성북구"), s("경기"), s("경기>경부1권>수원시"), s("경기>경부1권>수원시>장안구")];
  it("falls back from 구 to 시 to 시도", () => {
    expect(matchIndex(series, { sido: "서울특별시", sgg: "성북구" })?.name).toBe("서울>강북지역>성북구");
    expect(matchIndex(series, { sido: "경기도", sgg: "수원시 장안구" })?.name).toBe("경기>경부1권>수원시>장안구");
    expect(matchIndex(series, { sido: "경기도", sgg: "수원시 권선구" })?.name).toBe("경기>경부1권>수원시");
    expect(matchIndex(series, { sido: "인천광역시", sgg: "제물포구" })?.name).toBe("수도권");
    expect(matchIndex(series, null)?.name).toBe("수도권");
  });
});
