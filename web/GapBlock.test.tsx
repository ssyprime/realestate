import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { gapStat } from "../src/lib/calc";
import { GapBlock } from "./GapBlock";

const html = (el: React.ReactElement) => renderToStaticMarkup(el).replace(/<!-- -->/g, "");

describe("GapBlock", () => {
  it("shows sale/전세 medians, gap and 전세가율", () => {
    const g = gapStat([[0, 20261101, 5900, 1, 100000]], [[0, 20261102, 5900, 1, 65000, 0], [0, 20261103, 5900, 1, 5000, 90]], 0, "59", 20260601, 20261212);
    const out = html(<GapBlock gap={g} hasRents band="59" months={6} />);
    expect(out).toContain("매매 중위");
    expect(out).toContain("6.5억");
    expect(out).toContain("<b>3.5억</b>");
    expect(out).toContain("65.0%");
    expect(out).toContain("표본부족");
    expect(out).toContain("월세 1건은 갭 계산에서 뺐습니다");
  });
  it("says rent data is missing for bundles collected before this change", () => {
    const g = gapStat([[0, 20261101, 5900, 1, 100000]], [], 0, "59", 20260601, 20261212);
    expect(html(<GapBlock gap={g} hasRents={false} band="59" months={6} />)).toContain("전월세 자료가 아직 없어");
  });
  it("says when there was no 전세 in the period", () => {
    const g = gapStat([[0, 20261101, 5900, 1, 100000]], [], 0, "59", 20260601, 20261212);
    expect(html(<GapBlock gap={g} hasRents band="59" months={6} />)).toContain("이 기간 전세 계약이 없습니다");
  });
});
