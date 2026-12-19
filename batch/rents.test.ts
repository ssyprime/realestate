import { describe, expect, it } from "vitest";
import { OptionalSource } from "./guard";
import type { RawRent } from "./molit";
import { collectRents } from "./rents";

const row = (deposit: number): RawRent => ({
  aptNm: "가", umdNm: "종암동", jibun: "1", buildYear: "2005", area100: 5990, ymd: 20261101, floor: 3, deposit, monthlyRent: 0,
});

function memStore(init: Record<string, unknown> = {}) {
  const data = new Map(Object.entries(init));
  return {
    data,
    getJson: async <T,>(k: string) => (data.has(k) ? (data.get(k) as T) : null),
    putJson: async (k: string, v: unknown) => void data.set(k, v),
  };
}

const job = (over: Partial<Parameters<typeof collectRents>[0]>) => ({
  store: memStore(),
  lawd: "11290",
  months: ["202610", "202611"],
  refresh: new Set(["202611"]),
  source: new OptionalSource(3),
  fetch: async () => [row(1)],
  failures: [] as string[],
  concurrency: 2,
  ...over,
});

describe("collectRents", () => {
  it("uses saved months, fetches refresh months and saves them", async () => {
    const store = memStore({ "raw-rent/11290/202610.json": [row(10)] });
    const fetched: string[] = [];
    const out = await collectRents(job({ store, fetch: async (_l, ym) => (fetched.push(ym), [row(20)]) }));
    expect(fetched).toEqual(["202611"]);
    expect(out?.map((r) => r.deposit)).toEqual([10, 20]);
    expect(store.data.get("raw-rent/11290/202611.json")).toEqual([row(20)]);
  });

  it("falls back to the saved copy when a refresh month fails", async () => {
    const store = memStore({ "raw-rent/11290/202611.json": [row(7)] });
    const j = job({ store, fetch: async () => { throw new Error("down"); } });
    const out = await collectRents(j);
    expect(out?.map((r) => r.deposit)).toEqual([7]);
    expect([...j.failures].sort()).toEqual(["11290 202610: down", "11290 202611: down"]);
  });

  it("returns null (no rents in the bundle) when nothing is available", async () => {
    const out = await collectRents(job({ fetch: async () => { throw new Error("Forbidden"); } }));
    expect(out).toBeNull();
  });

  it("stops calling the API once the source switches off, across regions", async () => {
    const source = new OptionalSource(3);
    let calls = 0;
    const failing = async () => { calls++; throw new Error("Forbidden"); };
    const months = ["202607", "202608", "202609", "202610", "202611"];
    await collectRents(job({ source, months, refresh: new Set(months), fetch: failing, concurrency: 1 }));
    await collectRents(job({ source, months, refresh: new Set(months), fetch: failing, concurrency: 1, lawd: "11680" }));
    expect(calls).toBe(3);
    expect(source.on).toBe(false);
  });

  it("never throws, even if the store does", async () => {
    const store = { getJson: async () => { throw new Error("R2 GET: HTTP 500"); }, putJson: async () => {} };
    const j = job({ store, refresh: new Set() });
    await expect(collectRents(j)).resolves.toBeNull();
    expect(j.failures[0]).toMatch(/R2 GET/);
  });
});
