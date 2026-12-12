import { describe, expect, it } from "vitest";
import { parseBldTitle, parseNaverGeocode, parseNaverReverse, parseLandCharacteristics, parseLandUse, parseVworldCadastral, parseVworldSearch, sidoOf } from "./sources";

describe("lodge sources", () => {
  it("VWorld 검색 결과에서 PNU·좌표를 읽는다", () => {
    const j = { response: { status: "OK", result: { items: [{ id: "1144012700102570022", address: { parcel: "서울특별시 마포구 연남동 257-22" }, point: { x: "126.92", y: "37.56" } }] } } };
    expect(parseVworldSearch(j)).toEqual({ pnu: "1144012700102570022", address: "서울특별시 마포구 연남동 257-22", lng: 126.92, lat: 37.56 });
    expect(parseVworldSearch({ response: { status: "NOT_FOUND" } })).toBeNull();
  });

  it("도로명 검색 결과는 PNU 없이 좌표만", () => {
    const j = { response: { status: "OK", result: { items: [{ id: "1168010100103570000000000", address: { road: "서울특별시 강남구 강남대로 426" }, point: { x: 127.02, y: 37.5 } }] } } };
    expect(parseVworldSearch(j)!.pnu).toBeUndefined();
  });

  it("연속지적도에서 PNU 와 외곽선", () => {
    const j = { response: { status: "OK", result: { featureCollection: { features: [{ properties: { pnu: "1168010700105350013", addr: "서울특별시 강남구 신사동 535-13" }, geometry: { type: "MultiPolygon", coordinates: [[[[127, 37], [127.1, 37], [127.1, 37.1], [127, 37]]]] } }] } } } };
    const r = parseVworldCadastral(j)!;
    expect(r.pnu).toBe("1168010700105350013");
    expect(r.ring).toHaveLength(4);
  });

  it("토지이용계획: 접합은 제외", () => {
    const j = { landUses: { field: [
      { prposAreaDstrcCodeNm: "제2종일반주거지역", cnflcAtNm: "포함" },
      { prposAreaDstrcCodeNm: "지구단위계획구역", cnflcAtNm: "포함" },
      { prposAreaDstrcCodeNm: "소로2류(폭 8m~10m)", cnflcAtNm: "접합" },
      { prposAreaDstrcCodeNm: "상대보호구역", cnflcAtNm: "저촉" },
    ] } };
    expect(parseLandUse(j)).toEqual(["제2종일반주거지역", "지구단위계획구역", "상대보호구역"]);
    expect(parseLandUse({})).toEqual([]);
  });

  it("토지특성: 최신 연도", () => {
    const j = { landCharacteristicss: { field: [
      { stdrYear: "2024", roadSideCodeNm: "세로(가)", lndpclAr: "120.5", pblntfPclnd: "8000000" },
      { stdrYear: "2025", roadSideCodeNm: "세로(가)", lndpclAr: "120.5", pblntfPclnd: "8500000" },
    ] } };
    expect(parseLandCharacteristics(j)).toEqual({ roadSide: "세로(가)", landArea: 120.5, officialPrice: 8500000, year: "2025" });
  });

  it("건축물대장 표제부: 주건축물, 주차 합계, 단건 item 도 처리", () => {
    const one = { response: { body: { items: { item: { mainPurpsCdNm: "제1종근린생활시설", totArea: 224.3, useAprDay: "19750701", heit: 10.5, grndFlrCnt: 2, ugrndFlrCnt: 1, indrAutoUtcnt: 0, oudrAutoUtcnt: 1, indrMechUtcnt: 0, oudrMechUtcnt: 0, mainAtchGbCdNm: "주건축물" } } } } };
    const b = parseBldTitle(one)!;
    expect(b).toMatchObject({ mainUse: "제1종근린생활시설", totalArea: 224.3, useAprDay: "19750701", height: 10.5, parking: 1, count: 1 });
    const many = { response: { body: { items: { item: [
      { mainPurpsCdNm: "창고시설", totArea: 900, mainAtchGbCdNm: "부속건축물" },
      { mainPurpsCdNm: "숙박시설", totArea: 500, mainAtchGbCdNm: "주건축물", heit: 0, useAprDay: " " },
    ] } } } };
    const m = parseBldTitle(many)!;
    expect(m.mainUse).toBe("숙박시설");
    expect(m.height).toBeUndefined();
    expect(m.useAprDay).toBeUndefined();
    expect(parseBldTitle({ response: { body: { items: "" } } })).toBeNull();
  });

  it("시도 이름 정규화", () => {
    expect(sidoOf("서울 마포구 연남동")).toBe("서울특별시");
    expect(sidoOf("경기도 시흥시")).toBe("경기도");
    expect(sidoOf("어딘가")).toBeUndefined();
  });

  it("네이버 지오코딩·역지오코딩으로 PNU 조립", () => {
    expect(parseNaverGeocode({ addresses: [{ x: "127.0286", y: "37.4989", jibunAddress: "서울특별시 강남구 역삼동 858-12" }] })).toEqual({ lng: 127.0286, lat: 37.4989, address: "서울특별시 강남구 역삼동 858-12" });
    expect(parseNaverGeocode({ addresses: [] })).toBeNull();
    const rev = { status: { code: 0 }, results: [
      { name: "legalcode", code: { id: "1168010100" } },
      { name: "addr", code: { id: "1168010100" }, region: { area1: { name: "서울특별시" }, area2: { name: "강남구" }, area3: { name: "역삼동" }, area4: { name: "" } }, land: { type: "1", number1: "858", number2: "12" } },
    ] };
    expect(parseNaverReverse(rev)).toEqual({ pnu: "1168010100108580012", address: "서울특별시 강남구 역삼동 858-12" });
    const mt = { results: [{ name: "addr", code: { id: "1168010100" }, region: {}, land: { type: "2", number1: "5", number2: "" } }] };
    expect(parseNaverReverse(mt)!.pnu).toBe("1168010100200050000");
  });
});
