import type { Bundle, IndexFile, Meta, Region, WeeklyFile } from "../src/lib/types";

/** "/estatemap/" (vite base) */
const BASE = import.meta.env.BASE_URL;

export class Unauthorized extends Error {}

async function get<T>(url: string, noStore = false): Promise<T> {
  const res = await fetch(url, { credentials: "same-origin", cache: noStore ? "no-store" : "default" });
  if (res.status === 401) throw new Unauthorized();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export interface Config {
  authMode: "password" | "access";
  naverMapClientId: string;
  authed: boolean;
}

export const getConfig = () => get<Config>(`${BASE}api/config`, true);
export const getMeta = () => get<Meta>(`${BASE}data/meta.json`, true);
export const getRegions = (v: string) => get<Region[]>(`${BASE}data/regions.json?v=${encodeURIComponent(v)}`);

/** 없으면(아직 배치가 만들지 않았으면) null */
async function optional<T>(url: string): Promise<T | null> {
  try {
    return await get<T>(url);
  } catch (e) {
    if (e instanceof Unauthorized) throw e;
    return null;
  }
}
export const getWeekly = (v: string) => optional<WeeklyFile>(`${BASE}data/weekly.json?v=${encodeURIComponent(v)}`);
export const getIndex = (v: string) => optional<IndexFile>(`${BASE}data/index.json?v=${encodeURIComponent(v)}`);

const bundleCache = new Map<string, Promise<Bundle>>();
export function getBundle(lawd: string, v: string): Promise<Bundle> {
  let p = bundleCache.get(lawd);
  if (!p) {
    p = get<Bundle>(`${BASE}data/b/${lawd}.json?v=${encodeURIComponent(v)}`);
    bundleCache.set(lawd, p);
    p.catch(() => bundleCache.delete(lawd));
  }
  return p;
}

export interface GeoResponse {
  ok: boolean;
  grade?: "site" | "site_approx";
  lat?: number;
  lng?: number;
  address?: string;
  reason?: string;
}

export async function geocode(p: { sido: string; sgg: string; umd: string; jibun: string }): Promise<GeoResponse> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 2500);
  try {
    const res = await fetch(`${BASE}api/geocode?${new URLSearchParams(p)}`, { credentials: "same-origin", signal: ctl.signal });
    if (res.status === 401) throw new Unauthorized();
    return (await res.json()) as GeoResponse;
  } catch (e) {
    if (e instanceof Unauthorized) throw e;
    return { ok: false, reason: ctl.signal.aborted ? "timeout" : "upstream" };
  } finally {
    clearTimeout(timer);
  }
}

export async function login(password: string): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(`${BASE}api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password }),
  });
  return (await res.json()) as { ok: boolean; reason?: string };
}

export const logout = () => fetch(`${BASE}api/logout`, { method: "POST" });
