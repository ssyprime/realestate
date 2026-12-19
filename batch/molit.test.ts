import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchAptRents, toRent, toTrade } from "./molit";

const xml = (items: string, total: number) =>
  `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header>` +
  `<body><items>${items}</items><numOfRows>1000</numOfRows><pageNo>1</pageNo><totalCount>${total}</totalCount></body></response>`;

const rentItem = (deposit: string, monthlyRent: string) =>
  `<item><aptNm>래미안</aptNm><umdNm>종암동</umdNm><jibun>12</jibun><buildYear>2005</buildYear><excluUseAr>59.97</excluUseAr>` +
  `<dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>3</dealDay><deposit>${deposit}</deposit><monthlyRent>${monthlyRent}</monthlyRent>` +
  `<floor>7</floor><contractType>신규</contractType></item>`;

afterEach(() => vi.unstubAllGlobals());

describe("toRent", () => {
  it("parses deposit with commas and treats 0 or empty monthly rent as 전세", () => {
    const base = { aptNm: "가", umdNm: "종암동", jibun: "1", excluUseAr: "84.9", dealYear: "2026", dealMonth: "1", dealDay: "9", floor: "3" };
    expect(toRent({ ...base, deposit: "45,000", monthlyRent: "0" })).toMatchObject({ deposit: 45000, monthlyRent: 0, area100: 8490, ymd: 20260109, floor: 3 });
    expect(toRent({ ...base, deposit: "5,000", monthlyRent: "" })?.monthlyRent).toBe(0);
    expect(toRent({ ...base, deposit: "5,000", monthlyRent: "120" })?.monthlyRent).toBe(120);
  });
  it("drops rows without a deposit or date", () => {
    expect(toRent({ aptNm: "가", excluUseAr: "59", dealYear: "2026", dealMonth: "1", dealDay: "1" })).toBeNull();
  });
});

describe("toTrade (unchanged behaviour)", () => {
  it("skips cancelled trades and keeps aptSeq", () => {
    const base = { aptSeq: "11290-1", aptNm: "가", umdNm: "종암동", jibun: "1", excluUseAr: "59.9", dealYear: "2026", dealMonth: "11", dealDay: "2", dealAmount: "95,000", floor: "5" };
    expect(toTrade(base)).toMatchObject({ aptSeq: "11290-1", amount: 95000, area100: 5990 });
    expect(toTrade({ ...base, cdealType: "O" })).toBeNull();
  });
});

describe("fetchAptRents", () => {
  it("reads every item from the rent endpoint", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => (urls.push(url), new Response(xml(rentItem("30,000", "0") + rentItem("5,000", "90"), 2))));
    const rows = await fetchAptRents("KEY", "11290", "202611");
    expect(rows.map((r) => [r.deposit, r.monthlyRent])).toEqual([[30000, 0], [5000, 90]]);
    expect(urls[0]).toContain("/RTMSDataSvcAptRent/getRTMSDataSvcAptRent?");
    expect(urls[0]).toContain("LAWD_CD=11290&DEAL_YMD=202611");
  });
  it("throws when the key is not approved for the rent service (plain text reply)", async () => {
    vi.stubGlobal("fetch", async () => new Response("Forbidden", { status: 403 }));
    await expect(fetchAptRents("KEY", "11290", "202611")).rejects.toThrow(/HTTP 403 Forbidden/);
  });
  it("throws on an error code and hides the key", async () => {
    const body = `<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>30</returnReasonCode><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg></cmmMsgHeader></OpenAPI_ServiceResponse>`;
    vi.stubGlobal("fetch", async () => new Response(body));
    const err = await fetchAptRents("SECRET", "11290", "202611").catch((e: Error) => e);
    expect(String(err)).toMatch(/30 SERVICE_KEY_IS_NOT_REGISTERED_ERROR/);
    expect(String(err)).not.toContain("SECRET");
  });
});
