// 호스텔(관광숙박업 호스텔업) 용도변경 가능성 판정.
// 공공 자료(토지이용계획, 토지특성, 건축물대장)로 10개 관문을 신호등으로 매긴다.
// 배치도 이격처럼 공개 API 로 못 얻는 값은 사용자가 입력하면 반영한다.
// 기준값은 서울특별시 조례 기준이며, 다른 지자체는 LOCAL_RULES 에 추가한다.

export type Signal = "green" | "yellow" | "red" | "na";

export interface Building {
  name?: string;
  mainUse: string; // 주용도 (건축물대장 mainPurpsCdNm)
  totalArea: number; // 연면적 ㎡
  useAprDay?: string; // 사용승인일 YYYYMMDD
  height?: number; // m
  floorsUp?: number;
  floorsDown?: number;
  parking?: number; // 대장 주차 대수 합
}

export interface SideGap {
  side: string; // 예: 좌, 우, 상, 하
  kind: "lot" | "road";
  gap: number; // 건물 외벽 ~ 대지경계 m
  roadWidth?: number; // kind=road 일 때 도로 폭 m
  hasOpening?: boolean; // 이 면에 창·문이 있는지 (기본 true)
}

export interface ManualInput {
  sideGaps?: SideGap[];
  buildingLineGap?: number; // 건축선(도로 경계) 이격 m
  roadFrontage?: number; // 도로에 붙은 길이 m
  roadWidth?: number; // 실측 도로 폭 m (토지특성 등급보다 우선)
  relaxedRoadArea?: boolean; // 구청장이 지정·고시한 4m 완화 지역이고 20실 이하
}

export interface ParcelFacts {
  address: string;
  pnu: string;
  sido?: string; // 예: 서울특별시
  sgg?: string;
  /** 토지이용계획의 지역·지구 이름들 (예: 제2종일반주거지역, 지구단위계획구역, 상대보호구역) */
  zones: string[];
  /** 토지이용계획을 받지 못함 → 지역·지구 관문은 미확인(노랑) */
  zonesUnknown?: boolean;
  /** 토지특성 도로접면 (예: 광대세각, 중로한면, 소로각지, 세로(가), 세로(불), 맹지) */
  roadSide?: string;
  landArea?: number;
  officialPrice?: number; // 개별공시지가 원/㎡
  building?: Building;
  manual?: ManualInput;
  today?: string; // YYYY-MM-DD, 테스트용
}

export interface Gate {
  id: string;
  label: string;
  signal: Signal;
  summary: string;
  detail: string;
  law: string;
}

export interface Verdict {
  overall: "가능" | "조건부 가능" | "확인 필요" | "부적합";
  counts: Record<Signal, number>;
  headline: string;
  gates: Gate[];
  checklist: { label: string; detail: string; law: string }[];
}

interface LocalRule {
  buildingLineLargeArea: number; // 이 연면적 이상이면 건축선 이격 대상
  buildingLineGap: number;
  lotGapSmall: number; // 연면적 기준 미만
  lotGapLarge: number;
  lotGapAreaCut: number;
  parkingPerArea: number; // ㎡ 당 1대
  legacyCutoff: string; // 이 날짜 전 사용승인이면 기존건축물 특례 검토
  ordinance: string;
}

const SEOUL: LocalRule = {
  buildingLineLargeArea: 1000,
  buildingLineGap: 3.0,
  lotGapSmall: 1.0,
  lotGapLarge: 1.5,
  lotGapAreaCut: 1000,
  parkingPerArea: 134,
  legacyCutoff: "20070529",
  ordinance: "서울특별시 건축 조례·주차장 설치 및 관리 조례",
};

/** 시도별 기준. 아직 서울만 채웠고 나머지는 서울 값을 참고값으로 쓰며 그렇게 표시한다 */
export const LOCAL_RULES: Record<string, LocalRule> = { 서울특별시: SEOUL };

export const ROAD_MIN_WIDTH = 8; // 관광진흥법 시행령 §13①3가2) 주거지역 호스텔 접도 폭
export const ROAD_RELAXED_WIDTH = 4;
export const ROAD_MIN_FRONTAGE = 4;

/** 토지특성 도로접면 → 최소 폭 추정 (m). null = 접도 없음 */
export function roadGradeWidth(roadSide?: string): { min: number | null; label: string } {
  const s = roadSide ?? "";
  if (s.startsWith("광대")) return { min: 25, label: "광대로 25m 이상" };
  if (s.startsWith("중로")) return { min: 12, label: "중로 12~25m" };
  if (s.startsWith("소로")) return { min: 8, label: "소로 8~12m" };
  if (s.startsWith("세로")) return { min: 0, label: s.includes("불") ? "세로 8m 미만·차량 불가" : "세로 8m 미만" };
  if (s.startsWith("맹지")) return { min: null, label: "맹지(도로 접면 없음)" };
  return { min: -1, label: s ? s : "도로접면 자료 없음" };
}

const has = (zones: string[], ...keys: string[]) => zones.some((z) => keys.some((k) => z.includes(k)));

function ageYears(useAprDay: string | undefined, today: string): number | null {
  if (!useAprDay || !/^\d{8}$/.test(useAprDay)) return null;
  const y = Number(useAprDay.slice(0, 4)), m = Number(useAprDay.slice(4, 6)), d = Number(useAprDay.slice(6, 8));
  const t = new Date(today);
  let age = t.getFullYear() - y;
  if (t.getMonth() + 1 < m || (t.getMonth() + 1 === m && t.getDate() < d)) age--;
  return age;
}

const fmtDay = (d?: string) => (d && d.length === 8 ? `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6)}` : "미확인");

export function judgeHostel(p: ParcelFacts): Verdict {
  const today = p.today ?? new Date().toISOString().slice(0, 10);
  const rule = (p.sido && LOCAL_RULES[p.sido]) || SEOUL;
  const ruleNote = p.sido && LOCAL_RULES[p.sido] ? rule.ordinance : `${p.sido ?? "해당 지자체"} 조례 미입력 — 서울 기준을 참고로 적용`;
  const b = p.building;
  const area = b?.totalArea ?? 0;
  const age = ageYears(b?.useAprDay, today);
  const legacy = !!b?.useAprDay && b.useAprDay < rule.legacyCutoff;
  const legacyText = legacy
    ? `사용승인 ${fmtDay(b?.useAprDay)}(기준 2007.05.29 전)이라 기존건축물 특례로 이격 기준을 적용하지 않을 수 있습니다(관할 구청 재량).`
    : "";
  const zones = p.zones;
  const residential = has(zones, "일반주거");
  const exclusiveResidential = has(zones, "전용주거");
  const gates: Gate[] = [];

  // 도로 폭: 실측 입력 > 토지특성 등급
  const grade = roadGradeWidth(p.roadSide);
  const drawnRoad = Math.max(0, ...(p.manual?.sideGaps ?? []).filter((s) => s.kind === "road").map((s) => s.roadWidth ?? 0));
  const roadWidth =
    p.manual?.roadWidth ?? (drawnRoad > 0 ? Math.max(drawnRoad, grade.min ?? 0) : grade.min != null && grade.min >= 0 ? grade.min : undefined);
  const needWidth = p.manual?.relaxedRoadArea ? ROAD_RELAXED_WIDTH : ROAD_MIN_WIDTH;

  // 01 도로 접도 (주거지역에서 호스텔 입지 요건)
  {
    let signal: Signal, summary: string;
    if (grade.min === null) {
      signal = "red";
      summary = "맹지 — 도로에 접하지 않음";
    } else if (roadWidth === undefined) {
      signal = "yellow";
      summary = "도로 폭 확인 필요";
    } else if (roadWidth >= needWidth) {
      signal = p.manual?.roadFrontage !== undefined && p.manual.roadFrontage < ROAD_MIN_FRONTAGE ? "red" : "green";
      summary = signal === "red" ? `도로에 붙은 길이 ${p.manual!.roadFrontage}m < ${ROAD_MIN_FRONTAGE}m` : `충족 추정 (${p.manual?.roadWidth || drawnRoad ? `입력 ${roadWidth}m` : grade.label})`;
    } else {
      signal = residential ? "red" : "yellow";
      summary = `접한 도로 ${drawnRoad ? `${roadWidth}m` : grade.label} — 기준 ${needWidth}m 미달 추정`;
    }
    if (!residential && signal === "red" && grade.min !== null) signal = "yellow";
    gates.push({
      id: "road",
      label: "도로 접도",
      signal,
      summary,
      detail: `기준: 폭 ${ROAD_MIN_WIDTH}m 이상 도로에 ${ROAD_MIN_FRONTAGE}m 이상 접함 (구청장이 지정·고시한 지역의 20실 이하 호스텔은 ${ROAD_RELAXED_WIDTH}m). 토지특성 도로접면 '${p.roadSide ?? "미확인"}'. 도로 등급은 기초자료라 건축법상 도로 지정과 정확한 폭은 지적도·현장으로 확인하세요.${residential ? "" : " 주거지역이 아니면 입지 요건으로 쓰이지 않습니다."}`,
      law: "관광진흥법 시행령 §13①3가2)",
    });
  }

  // 02 용도지역
  {
    let signal: Signal, summary: string;
    const zoneNames = zones.filter((z) => z.endsWith("지역") && !z.includes("도시지역")).join(", ") || "미확인";
    if (exclusiveResidential) {
      signal = "red";
      summary = "전용주거지역 — 호스텔 불가";
    } else if (residential) {
      const roadOk = gates[0].signal === "green";
      signal = roadOk ? "green" : "yellow";
      summary = roadOk ? "일반주거 · 도로 요건 충족으로 입지 가능 추정" : "일반주거 · 도로 요건을 풀어야 입지 가능";
    } else if (has(zones, "상업", "준주거", "준공업")) {
      signal = "green";
      summary = "입지 가능 추정";
    } else if (has(zones, "녹지", "관리", "농림", "자연환경")) {
      signal = "yellow";
      summary = "녹지·관리지역 — 건축 가능 용도 확인 필요";
    } else {
      signal = "yellow";
      summary = "용도지역 확인 필요";
    }
    gates.push({ id: "zone", label: "용도지역", signal, summary, detail: `현 용도지역: ${zoneNames}. 한 필지에 여러 지역이 걸치면 가장 엄격한 쪽으로 봤습니다.`, law: "관광진흥법 시행령 §13①3, 국토계획법 시행령 별표" });
  }

  // 03 지구단위계획
  {
    const inPlan = has(zones, "지구단위계획");
    gates.push({
      id: "plan",
      label: "지구단위계획",
      signal: inPlan ? "yellow" : "green",
      summary: inPlan ? "지구단위계획구역 — 획지별 불허용도 확인 필요" : "구역 표기 없음",
      detail: inPlan
        ? "결정조서·시행지침에서 이 획지의 불허용도(또는 허용용도 목록)에 숙박시설이 있는지 확인하세요. 허용용도 열거 방식인데 숙박이 없으면 불가입니다."
        : "토지이용계획에 지구단위계획구역 표기가 없습니다.",
      law: "국토계획법 §52·§54",
    });
  }

  // 04 정비구역
  {
    const inRedev = has(zones, "정비구역", "정비예정구역", "재정비촉진");
    gates.push({
      id: "redev",
      label: "정비구역",
      signal: inRedev ? "yellow" : "green",
      summary: inRedev ? "정비(예정)구역 — 행위 제한 확인" : "표기 없음",
      detail: inRedev ? "정비구역 안에서는 용도변경 등 행위허가가 제한될 수 있습니다." : "토지이용계획에 정비구역·정비예정구역 표기가 없습니다.",
      law: "도시정비법 §19",
    });
  }

  // 05 학교 보호구역
  {
    const absolute = has(zones, "절대보호구역");
    const relative = has(zones, "상대보호구역", "교육환경보호구역");
    gates.push({
      id: "school",
      label: "학교 보호구역",
      signal: absolute ? "red" : relative ? "yellow" : "green",
      summary: absolute ? "절대보호구역 — 불가" : relative ? "상대보호구역 — 교육환경보호위원회 심의 통과 필요" : "보호구역 표기 없음",
      detail: relative || absolute
        ? "호스텔업·일반숙박은 금지 제외 대상이 아니어서 심의가 필요합니다. 관할 교육지원청의 과거 해제 사례(교육환경정보시스템)를 함께 보세요. 절대보호구역은 학교 출입문 50m로 정해져 교육청 확인이 필요합니다."
        : "토지이용계획에 교육환경보호구역 표기가 없습니다.",
      law: "교육환경법 §8·§9",
    });
  }

  // 06 건축선 이격
  {
    let g: Gate;
    if (!b) {
      g = { id: "bline", label: "건축선 이격", signal: "yellow", summary: "건축물대장 미확인", detail: "", law: "건축법 §58" };
    } else if (area < rule.buildingLineLargeArea) {
      g = { id: "bline", label: "건축선 이격", signal: "na", summary: "대상 아님(조례)", detail: `연면적 ${area}㎡ — ${rule.buildingLineLargeArea.toLocaleString()}㎡ 이상만 대상입니다.`, law: "건축법 §58 · 지자체 건축조례" };
    } else {
      const v = p.manual?.buildingLineGap;
      const ok = v !== undefined && v >= rule.buildingLineGap;
      g = {
        id: "bline",
        label: "건축선 이격",
        signal: ok ? "green" : "yellow",
        summary: v === undefined ? `도면 실측 필요 (기준 ${rule.buildingLineGap}m)` : ok ? `${v}m ≥ ${rule.buildingLineGap}m` : `${v}m < ${rule.buildingLineGap}m${legacy ? " · 특례 검토" : ""}`,
        detail: `연면적 ${area}㎡ ≥ ${rule.buildingLineLargeArea}㎡ 라 도로 쪽 건축선에서 ${rule.buildingLineGap}m 띄워야 합니다. ${legacyText}`,
        law: "건축법 §58 · 지자체 건축조례",
      };
      if (v !== undefined && !ok && !legacy) g.signal = "red";
    }
    gates.push(g);
  }

  // 07 인접대지 이격 (대지 안의 공지)
  const need = area >= rule.lotGapAreaCut ? rule.lotGapLarge : rule.lotGapSmall;
  const lotSides = (p.manual?.sideGaps ?? []).filter((s) => s.kind === "lot");
  {
    let signal: Signal = "yellow", summary = `배치도 실측 필요 (기준 ${need}m)`;
    if (lotSides.length) {
      const min = Math.min(...lotSides.map((s) => s.gap));
      if (min >= need) {
        signal = "green";
        summary = `최소 ${min}m ≥ ${need}m`;
      } else {
        signal = legacy ? "yellow" : "red";
        summary = `최소 ${min}m < ${need}m${legacy ? " · 기존건축물 특례 검토" : ""}`;
      }
    }
    gates.push({
      id: "lotgap",
      label: "인접대지 이격",
      signal,
      summary,
      detail: `연면적 ${area}㎡ 기준 대지 안의 공지 ${need}m. ${lotSides.map((s) => `${s.side} ${s.gap}m`).join(" · ")} ${legacyText}`.trim(),
      law: "건축법 §58 · 시행령 별표2",
    });
  }

  // 08 개구부 (창이 있는 면의 이격 ≥ 높이/2)
  {
    const sides = p.manual?.sideGaps ?? [];
    const h = b?.height;
    let signal: Signal = "yellow", summary = "높이·배치도 확인 필요", detail = "";
    if (h && sides.length) {
      const half = h / 2;
      const short = sides
        .filter((s) => s.hasOpening !== false)
        .map((s) => ({ s, d: s.gap + (s.kind === "road" ? s.roadWidth ?? 0 : 0) }))
        .filter((x) => x.d < half);
      if (!short.length) {
        signal = "green";
        summary = `창이 있는 모든 면 ≥ ${half.toFixed(1)}m`;
      } else {
        summary = `${short.map((x) => x.s.side).join("·")} ${short.length}면 개구부 폐쇄 필요`;
      }
      detail = `기준 높이 ${h}m의 1/2 = ${half.toFixed(1)}m. ${sides.map((s) => `${s.side}${s.kind === "road" ? `(도로 ${s.roadWidth ?? "?"}m)` : ""} ${(s.gap + (s.kind === "road" ? s.roadWidth ?? 0 : 0)).toFixed(1)}m`).join(" · ")}. 미달 면은 창·문을 막고 내부로 출입을 확보하면 해소됩니다.`;
    } else if (h) {
      detail = `기준 높이 ${h}m의 1/2 = ${(h / 2).toFixed(1)}m. 면별 이격을 입력하세요.`;
    }
    gates.push({ id: "opening", label: "개구부", signal, summary, detail, law: "관광진흥법 시행령 §13①3나" });
  }

  // 09 주차
  {
    let g: Gate;
    if (!b) {
      g = { id: "parking", label: "주차", signal: "yellow", summary: "건축물대장 미확인", detail: "", law: "주차장법 §19" };
    } else {
      const required = Math.max(0, Math.round(area / rule.parkingPerArea));
      const exempt = age !== null && age >= 5 && area < 1000;
      const have = b.parking;
      if (exempt) {
        g = { id: "parking", label: "주차", signal: "green", summary: "추가 확보 면제", detail: `사용승인 ${age}년 경과·연면적 ${area}㎡(1,000㎡ 미만) 용도변경은 부설주차장 추가 확보가 필요 없습니다. 참고 필요 대수 ${required}대.`, law: "주차장법 시행령 §6④" };
      } else if (have !== undefined && have >= required) {
        g = { id: "parking", label: "주차", signal: "green", summary: `대장 ${have}대 ≥ 필요 ${required}대`, detail: `필요 ≈ 연면적 ${area}㎡ ÷ ${rule.parkingPerArea}㎡ = ${required}대 (${ruleNote}).`, law: "주차장법 §19" };
      } else {
        g = {
          id: "parking",
          label: "주차",
          signal: "yellow",
          summary: have === undefined ? `필요 ${required}대 · 대장 주차 미확인` : `부족 ${required - have}대 추정`,
          detail: `필요 ≈ 연면적 ${area}㎡ ÷ ${rule.parkingPerArea}㎡ = ${required}대 (${ruleNote}). 대장 ${have ?? "?"}대. 인근 외부주차장 확보(직선 300m·도보 600m 등 조례 요건)나 설치비 납부로 해소할 수 있습니다.`,
          law: "주차장법 §19 · 시행령 §6④",
        };
      }
    }
    gates.push(g);
  }

  // 10 구조·연식
  {
    let signal: Signal = "green", summary = "확인 대상 아님", law = "건축법 §48";
    if (age === null) {
      signal = "yellow";
      summary = "사용승인일 미확인";
    } else if (age >= 50) {
      signal = "yellow";
      summary = `준공 ${age}년 — 정밀안전진단 필요 추정`;
      law = "시설물안전법";
    } else if (age >= 30) {
      signal = "yellow";
      summary = `준공 ${age}년 — 구조안전확인서 필요 추정`;
    } else {
      summary = `준공 ${age}년`;
    }
    gates.push({ id: "age", label: "구조·연식", signal, summary, detail: `사용승인 ${fmtDay(b?.useAprDay)}. 30년 이상이면 구조 안전 확인 대상입니다.`, law });
  }

  if (p.zonesUnknown) {
    for (const g of gates) {
      if (["zone", "plan", "redev", "school"].includes(g.id)) {
        g.signal = "yellow";
        g.summary = "토지이용계획 미확인";
        g.detail = "토지이용계획을 받지 못해 판단하지 않았습니다. 토지이음(eum.go.kr)에서 이 필지의 지역·지구를 확인하세요.";
      }
    }
  }

  const counts: Record<Signal, number> = { green: 0, yellow: 0, red: 0, na: 0 };
  for (const g of gates) counts[g.signal]++;
  const reds = gates.filter((g) => g.signal === "red");
  const overall: Verdict["overall"] = reds.length
    ? "부적합"
    : counts.yellow === 0
      ? "가능"
      : gates.some((g) => g.signal === "yellow" && ["school", "opening", "parking", "plan"].includes(g.id))
        ? "조건부 가능"
        : "확인 필요";
  const headline = reds.length
    ? `현재 조건으로는 전환 불가 — ${reds.map((g) => g.label).join(", ")}`
    : counts.yellow
      ? `서류로 막히는 곳은 없습니다. 노랑 ${counts.yellow}곳은 조건을 풀거나 현장·고시 확인이 남았습니다.`
      : "확인한 관문을 모두 통과했습니다.";

  const isLodging = (b?.mainUse ?? "").includes("숙박");
  const checklist = [
    { label: "현 용도", detail: isLodging ? `주용도 ${b?.mainUse} — 숙박시설 내 업종 변경 절차 확인` : `주용도 ${b?.mainUse ?? "미확인"} — 숙박시설로 용도변경(허가/신고) 절차 필요`, law: "건축법 §19" },
    { label: "정화조 용량", detail: "숙박 오수량 기준으로 정화조 용량 재산정", law: "하수도법 §34" },
    {
      label: "소방 설비",
      detail: area >= 600 ? `연면적 ${area}㎡ ≥ 600㎡ — 스프링클러 설치 대상 추정, 3층 이상 객실 완강기` : `연면적 ${area || "?"}㎡ — 스프링클러 기준 미만 추정(피난·완강기 확인)`,
      law: "소방시설법",
    },
    { label: "위반건축물·승인 유형", detail: "대장 위반건축물 등재와 허가/신고 유형 확인", law: "건축법 §11·§14" },
    { label: "개구부 차폐", detail: "인접대지 경계 1.5m 이내 외벽 창은 방화유리(비차열 20분 이상), 이웃 주택이 보이는 창은 차면시설", law: "건축법 §52④ · 시행령 §55" },
  ];

  return { overall, counts, headline, gates, checklist };
}

/** PNU(19자리) → 건축물대장 조회 키 */
export function pnuToBldKey(pnu: string): { sigunguCd: string; bjdongCd: string; platGbCd: string; bun: string; ji: string } | null {
  if (!/^\d{19}$/.test(pnu)) return null;
  return { sigunguCd: pnu.slice(0, 5), bjdongCd: pnu.slice(5, 10), platGbCd: pnu[10] === "2" ? "1" : "0", bun: pnu.slice(11, 15), ji: pnu.slice(15, 19) };
}
