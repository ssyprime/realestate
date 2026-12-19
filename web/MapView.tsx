import { useEffect, useRef, useState } from "react";
import type { MergedComplex, MergedOffering } from "../src/lib/calc";
import { signalTone, type Signal } from "../src/lib/rent";

/* 네이버 지도 JS SDK v3 최소 타입 */
declare global {
  interface Window {
    naver?: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    __reNaverReady?: () => void;
  }
}

let sdk: Promise<void> | null = null;
function loadSdk(clientId: string): Promise<void> {
  if (sdk) return sdk;
  sdk = new Promise((resolve, reject) => {
    window.__reNaverReady = () => resolve();
    const s = document.createElement("script");
    s.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(clientId)}&callback=__reNaverReady`;
    s.onerror = () => reject(new Error("지도 SDK 로드 실패"));
    document.head.appendChild(s);
  });
  return sdk;
}

export interface MapPoint {
  key: string;
  lat: number;
  lng: number;
  kind: "rank" | "dot" | "offer";
  label: string;
  title: string;
  tone?: "high" | "drop" | "ratio" | null;
}

export function toPoints(complexes: MergedComplex[], topIdx: number[], offerings: MergedOffering[], sigs?: Map<number, Signal>): MapPoint[] {
  const pts: MapPoint[] = [];
  const rankOf = new Map(topIdx.map((i, k) => [i, k + 1]));
  complexes.forEach((c, i) => {
    if (c.lat === null || c.lng === null) return;
    const r = rankOf.get(i);
    pts.push({ key: `c${i}`, lat: c.lat, lng: c.lng, kind: r ? "rank" : "dot", label: r ? String(r) : "", title: c.name, tone: signalTone(sigs?.get(i)) });
  });
  offerings.forEach((o, i) => {
    if (o.lat === null || o.lng === null) return;
    pts.push({ key: `o${i}`, lat: o.lat, lng: o.lng, kind: "offer", label: "분양", title: o.name });
  });
  // 순위 표식이 위로 오게 마지막에 그린다
  return pts.sort((a, b) => (a.kind === "rank" ? 1 : 0) - (b.kind === "rank" ? 1 : 0));
}

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
const html = (p: MapPoint) => {
  const tone = p.tone ? ` tone-${p.tone}` : "";
  return p.kind === "rank"
    ? `<div class="mk mk-rank${tone}" title="${esc(p.title)}">${p.label}</div>`
    : p.kind === "offer"
      ? `<div class="mk mk-offer" title="${esc(p.title)}">${p.label}</div>`
      : `<div class="mk mk-dot${tone}" title="${esc(p.title)}"></div>`;
};

export function MapView(props: {
  clientId: string;
  center: [number, number] | null;
  radiusKm: number | null;
  points: MapPoint[];
  focus: [number, number] | null;
  onPick?: (key: string) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  const layer = useRef<any[]>([]); // eslint-disable-line @typescript-eslint/no-explicit-any
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!props.clientId) return setError("지도 Client ID 가 설정되지 않았습니다");
    loadSdk(props.clientId)
      .then(() => {
        const n = window.naver.maps;
        map.current = new n.Map(el.current, { center: new n.LatLng(37.5665, 126.978), zoom: 13, scaleControl: true, mapTypeControl: true });
        setReady(true);
      })
      .catch((e: Error) => setError(e.message));
  }, [props.clientId]);

  useEffect(() => {
    if (!ready) return;
    const n = window.naver.maps;
    for (const o of layer.current) o.setMap(null);
    layer.current = [];
    if (props.center) {
      const c = new n.LatLng(props.center[0], props.center[1]);
      layer.current.push(new n.Marker({ map: map.current, position: c, icon: { content: '<div class="mk mk-base"></div>', anchor: new n.Point(8, 8) }, zIndex: 300 }));
      if (props.radiusKm) {
        layer.current.push(new n.Circle({ map: map.current, center: c, radius: props.radiusKm * 1000, strokeColor: "#1d3557", strokeOpacity: 0.6, strokeWeight: 2, fillColor: "#1d3557", fillOpacity: 0.05 }));
      }
    }
    for (const p of props.points) {
      const size = p.kind === "dot" ? 10 : p.kind === "rank" ? 26 : 34;
      const m = new n.Marker({
        map: map.current, position: new n.LatLng(p.lat, p.lng), title: p.title,
        icon: { content: html(p), anchor: new n.Point(size / 2, size / 2) },
        zIndex: p.kind === "rank" ? 200 : p.kind === "offer" ? 150 : 100,
      });
      if (props.onPick) n.Event.addListener(m, "click", () => props.onPick!(p.key));
      layer.current.push(m);
    }
  }, [ready, props.center, props.radiusKm, props.points, props.onPick]);

  useEffect(() => {
    if (!ready || !props.center) return;
    const n = window.naver.maps;
    map.current.setCenter(new n.LatLng(props.center[0], props.center[1]));
    const r = props.radiusKm ?? 5;
    map.current.setZoom(r <= 1 ? 15 : r <= 3 ? 14 : r <= 5 ? 13 : r <= 10 ? 12 : 11);
  }, [ready, props.center, props.radiusKm]);

  useEffect(() => {
    if (!ready || !props.focus) return;
    const n = window.naver.maps;
    map.current.setCenter(new n.LatLng(props.focus[0], props.focus[1]));
    if (map.current.getZoom() < 15) map.current.setZoom(15);
  }, [ready, props.focus]);

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      {error && <div className="map-error">{error}</div>}
    </div>
  );
}
