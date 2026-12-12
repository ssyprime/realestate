import { describe, expect, it } from "vitest";
import { judgeHostel, pnuToBldKey, roadGradeWidth, type ParcelFacts } from "./hostel";

const today = "2026-11-05";
const sig = (v: ReturnType<typeof judgeHostel>, id: string) => v.gates.find((g) => g.id === id)!.signal;

// 공개 자료로 확인 가능한 사실만 넣은 예시 3건 (서울 강남·마포)
const yeoksam: ParcelFacts = {
  address: "서울특별시 강남구 역삼동 815-5",
  pnu: "1168010100108150005",
  sido: "서울특별시",
  zones: ["도시지역", "제3종일반주거지역", "일반상업지역", "상대보호구역"],
  roadSide: "광대세각",
  building: { mainUse: "제1종근린생활시설", totalArea: 2520, useAprDay: "19911125", height: 27.7, floorsUp: 6, floorsDown: 3, parking: 15 },
  manual: {
    sideGaps: [
      { side: "우", kind: "lot", gap: 1.67 },
      { side: "좌", kind: "road", gap: 0, roadWidth: 8 },
      { side: "하", kind: "road", gap: 0, roadWidth: 6 },
    ],
  },
  today,
};

const sinsa: ParcelFacts = {
  address: "서울특별시 강남구 신사동 535-13",
  pnu: "1168010700105350013",
  sido: "서울특별시",
  zones: ["도시지역", "제2종일반주거지역", "지구단위계획구역"],
  roadSide: "중로한면",
  building: { mainUse: "제1종근린생활시설", totalArea: 227, useAprDay: "19780607", floorsUp: 2, floorsDown: 1 },
  today,
};

const yeonnam: ParcelFacts = {
  address: "서울특별시 마포구 연남동 257-22",
  pnu: "1144012700102570022",
  sido: "서울특별시",
  zones: ["도시지역", "제2종일반주거지역", "지구단위계획구역"],
  roadSide: "세로(가)",
  building: { mainUse: "제1종근린생활시설", totalArea: 224, useAprDay: "19750701", height: 10.5, floorsUp: 2, floorsDown: 1, parking: 1 },
  manual: {
    sideGaps: [
      { side: "상", kind: "lot", gap: 1.4 },
      { side: "좌", kind: "lot", gap: 0.713 },
      { side: "우", kind: "road", gap: 0, roadWidth: 4 },
    ],
  },
  today,
};

describe("hostel judge", () => {
  it("도로접면 등급을 최소 폭으로 바꾼다", () => {
    expect(roadGradeWidth("광대세각").min).toBe(25);
    expect(roadGradeWidth("중로한면").min).toBe(12);
    expect(roadGradeWidth("세로(가)").min).toBe(0);
    expect(roadGradeWidth("맹지").min).toBeNull();
  });

  it("역삼동: 빨강 없음, 학교·개구부·주차·연식은 노랑 → 조건부 가능", () => {
    const v = judgeHostel(yeoksam);
    expect(v.counts.red).toBe(0);
    expect(v.overall).toBe("조건부 가능");
    expect(sig(v, "road")).toBe("green");
    expect(sig(v, "zone")).toBe("green");
    expect(sig(v, "school")).toBe("yellow");
    expect(sig(v, "opening")).toBe("yellow");
    expect(v.gates.find((g) => g.id === "opening")!.summary).toContain("3면");
    expect(v.gates.find((g) => g.id === "parking")!.summary).toContain("부족 4대");
    expect(sig(v, "lotgap")).toBe("green"); // 1.67m ≥ 1.5m
    expect(v.gates.find((g) => g.id === "age")!.summary).toContain("구조안전확인서");
  });

  it("신사동: 소규모·노후라 주차 면제, 건축선 대상 아님, 이격은 실측 필요", () => {
    const v = judgeHostel(sinsa);
    expect(v.counts.red).toBe(0);
    expect(sig(v, "parking")).toBe("green");
    expect(sig(v, "bline")).toBe("na");
    expect(sig(v, "lotgap")).toBe("yellow");
    expect(sig(v, "road")).toBe("green");
    expect(v.gates.find((g) => g.id === "age")!.summary).toContain("구조안전확인서"); // 48년
  });

  it("연남동: 8m 미만 도로라 부적합, 50년 넘어 정밀안전진단", () => {
    const v = judgeHostel(yeonnam);
    expect(v.overall).toBe("부적합");
    expect(sig(v, "road")).toBe("red");
    expect(sig(v, "zone")).toBe("yellow");
    expect(sig(v, "lotgap")).toBe("yellow"); // 0.713 < 1.0 이지만 2007년 전 승인이라 특례 검토
    expect(v.gates.find((g) => g.id === "age")!.summary).toContain("정밀안전진단");
    expect(v.headline).toContain("도로 접도");
  });

  it("완화 지역(4m·20실 이하)이면 연남동 도로는 통과", () => {
    const v = judgeHostel({ ...yeonnam, manual: { ...yeonnam.manual, relaxedRoadArea: true } });
    expect(sig(v, "road")).toBe("green");
  });

  it("전용주거·절대보호구역은 빨강", () => {
    const v = judgeHostel({ ...sinsa, zones: ["제1종전용주거지역", "절대보호구역"] });
    expect(sig(v, "zone")).toBe("red");
    expect(sig(v, "school")).toBe("red");
  });

  it("PNU 를 건축물대장 키로 나눈다", () => {
    expect(pnuToBldKey("1168010100108150005")).toEqual({ sigunguCd: "11680", bjdongCd: "10100", platGbCd: "0", bun: "0815", ji: "0005" });
    expect(pnuToBldKey("1168010100208150005")!.platGbCd).toBe("1");
  });

  it("토지이용계획을 못 받으면 지역·지구 관문을 초록으로 두지 않는다", () => {
    const v = judgeHostel({ ...sinsa, zones: [], zonesUnknown: true });
    for (const id of ["zone", "plan", "redev", "school"]) expect(sig(v, id)).toBe("yellow");
  });
});
