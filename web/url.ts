import { RADII, type Scope } from "../src/lib/calc";
import type { Band } from "../src/lib/types";

export interface UrlState {
  lawd: string | null;
  umd: string;
  jibun: string;
  band: Band;
  months: 6 | 12;
  years: 1 | 2 | 3;
  scope: Scope | null;
  min5: boolean;
  mode: "map" | "weekly";
}

export function readUrl(search: string): UrlState {
  const s = new URLSearchParams(search);
  const y = Number(s.get("y"));
  const scope = s.get("scope");
  return {
    lawd: s.get("lawd"),
    umd: s.get("umd") ?? "",
    jibun: (s.get("jibun") ?? "").slice(0, 20),
    band: s.get("band") === "84" ? "84" : "59",
    months: s.get("m") === "12" ? 12 : 6,
    years: y === 1 || y === 2 ? y : 3,
    scope: scope === "sgg" ? "sgg" : (RADII.find((r) => String(r) === scope) ?? null),
    min5: s.get("min5") === "1",
    mode: s.get("view") === "weekly" ? "weekly" : "map",
  };
}

export function writeUrl(st: UrlState): void {
  if (!st.lawd) {
    history.replaceState(null, "", st.mode === "weekly" ? "?view=weekly" : location.pathname);
    return;
  }
  const s = new URLSearchParams({ lawd: st.lawd, band: st.band, m: String(st.months), y: String(st.years) });
  if (st.umd) s.set("umd", st.umd);
  if (st.jibun) s.set("jibun", st.jibun);
  if (st.scope !== null) s.set("scope", String(st.scope));
  if (st.min5) s.set("min5", "1");
  if (st.mode === "weekly") s.set("view", "weekly");
  history.replaceState(null, "", `?${s}`);
}
