import { describe, expect, it } from "vitest";
import { FailureBreaker, mergeRegions, OptionalSource, shouldWriteBundle } from "./guard";

describe("FailureBreaker", () => {
  it("trips only after limit consecutive failures", () => {
    const b = new FailureBreaker(3);
    expect(b.failure()).toBe(false);
    expect(b.failure()).toBe(false);
    expect(b.failure()).toBe(true);
  });

  it("resets the streak on success", () => {
    const b = new FailureBreaker(3);
    b.failure();
    b.failure();
    b.success();
    expect(b.count).toBe(0);
    expect(b.failure()).toBe(false);
    expect(b.failure()).toBe(false);
    expect(b.failure()).toBe(true);
  });
});

describe("shouldWriteBundle", () => {
  it("writes when every month came back", () => {
    expect(shouldWriteBundle(0, true)).toBe(true);
  });
  it("keeps the previous bundle when months are missing", () => {
    expect(shouldWriteBundle(36, true)).toBe(false);
    expect(shouldWriteBundle(1, true)).toBe(false);
  });
  it("writes a partial bundle when there is nothing to keep", () => {
    expect(shouldWriteBundle(5, false)).toBe(true);
  });
});

describe("mergeRegions", () => {
  const r = (lawd: string, tag = "old") => ({ lawd, tag });

  it("full run: fresh entries plus kept regions, drops the rest of the old list", () => {
    const prev = [r("11110"), r("41273"), r("99999")];
    const fresh = [r("11110", "new")];
    expect(mergeRegions(prev, fresh, new Set(["41273"]), false)).toEqual([r("11110", "new"), r("41273")]);
  });

  it("partial run: keeps every old entry it did not touch", () => {
    const prev = [r("11110"), r("11290")];
    const fresh = [r("11290", "new")];
    expect(mergeRegions(prev, fresh, new Set(), true)).toEqual([r("11110"), r("11290", "new")]);
  });
});

describe("OptionalSource", () => {
  it("switches off after limit consecutive failures and reports failed when nothing worked", () => {
    const s = new OptionalSource(2);
    expect(s.failure()).toBe(false);
    expect(s.failure()).toBe(true);
    expect(s.on).toBe(false);
    expect(s.failure()).toBe(false); // 이미 꺼졌으면 다시 알리지 않음
    expect(s.status()).toMatch(/^failed \(3 실패/);
  });
  it("reports partial when some calls worked", () => {
    const s = new OptionalSource(5);
    s.success();
    s.failure();
    expect(s.on).toBe(true);
    expect(s.status()).toBe("partial (1 실패)");
  });
  it("reports ok with no failures", () => {
    const s = new OptionalSource(5);
    s.success();
    expect(s.status()).toBe("ok");
  });
});
