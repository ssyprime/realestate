import type { District } from "../src/lib/imjang/districts";
import type { Deal, DealMode, HouseType } from "../src/lib/imjang/trades";
import type { Note } from "./note";

const API = "/imjang/api";
export class Unauthorized extends Error {}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "same-origin", cache: "no-store", ...init });
  if (res.status === 401) throw new Unauthorized();
  const j = (await res.json().catch(() => null)) as T & { ok?: boolean; detail?: string; reason?: string };
  if (!res.ok) throw new Error(j?.detail || j?.reason || `HTTP ${res.status}`);
  return j;
}

export interface Config { authed: boolean; naverMapClientId: string }
export const getConfig = () => req<Config>(`${API}/config`);
export const login = (password: string) =>
  fetch(`${API}/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) }).then(
    (r) => r.json() as Promise<{ ok: boolean; reason?: string }>,
  );

export interface DistrictsResponse { ok: boolean; fetchedAt: string; districts: District[]; stale?: boolean; detail?: string }
export const getDistricts = (refresh = false) => req<DistrictsResponse>(`${API}/districts${refresh ? "?refresh=1" : ""}`);

export const getTrades = (lawd: string, ym: string, type: HouseType, mode: DealMode) =>
  req<{ ok: boolean; deals: Deal[] }>(`${API}/trades?${new URLSearchParams({ lawd, ym, type, mode })}`);

export type NotesIndex = Record<string, { name: string; gu: string; updatedAt: string; fav: boolean; count: number }>;
export const getNotesIndex = () => req<{ ok: boolean; index: NotesIndex }>(`${API}/notes`).then((r) => r.index);
export const getNote = (id: string) => req<Note | null>(`${API}/notes/${encodeURIComponent(id)}`);
export const putNote = (id: string, note: Note) =>
  req<{ ok: boolean; updatedAt: string }>(`${API}/notes/${encodeURIComponent(id)}`, {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(note),
  });
