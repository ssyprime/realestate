import type { Region } from "../src/lib/types";

export interface Candidate {
  region: Region;
  umd: string;
  jibun: string;
  label: string;
}

const JIBUN = /((?:산\s*)?\d+(?:-\d+)?)\s*(?:번지)?\s*$/;

/** "성북구 종암동 123-4", "종암동", "서울 성북구 종암동" 같은 입력에서 후보를 찾는다 */
export function searchRegions(regions: Region[], input: string, limit = 8): Candidate[] {
  const text = input.trim().replace(/\s+/g, " ");
  if (!text) return [];
  const jm = text.match(JIBUN);
  const jibun = jm ? jm[1].replace(/\s+/g, "") : "";
  const words = (jm ? text.slice(0, jm.index) : text).split(" ").filter(Boolean);
  if (!words.length) return [];
  const out: Candidate[] = [];
  for (const r of regions) {
    const sggWords = `${r.sido} ${r.sgg}`;
    for (const umd of r.umds) {
      const hay = `${sggWords} ${umd}`;
      if (words.every((w) => hay.includes(w)) && words.some((w) => umd.startsWith(w) || w === umd)) {
        out.push({ region: r, umd, jibun, label: `${r.sido} ${r.sgg} ${umd}${jibun ? ` ${jibun}` : ""}` });
      }
    }
    if (!out.some((c) => c.region === r) && words.every((w) => sggWords.includes(w))) {
      out.push({ region: r, umd: "", jibun: "", label: `${r.sido} ${r.sgg} (전체)` });
    }
  }
  return out.slice(0, limit);
}
