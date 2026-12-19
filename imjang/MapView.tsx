import { useEffect, useRef, useState } from "react";
import type { District } from "../src/lib/imjang/districts";
import { STAGE_GROUPS, UNKNOWN_GROUP } from "../src/lib/imjang/stage";

declare global {
  interface Window {
    naver?: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    __imNaverReady?: () => void;
  }
}

let sdk: Promise<void> | null = null;
function loadSdk(clientId: string): Promise<void> {
  if (sdk) return sdk;
  sdk = new Promise((resolve, reject) => {
    window.__imNaverReady = () => resolve();
    const s = document.createElement("script");
    s.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(clientId)}&callback=__imNaverReady`;
    s.onerror = () => reject(new Error("지도 SDK 로드 실패"));
    document.head.appendChild(s);
  });
  return sdk;
}

const COLOR = new Map([...STAGE_GROUPS, UNKNOWN_GROUP].map((g) => [g.key, g.color]));

export function MapView(props: { clientId: string; districts: District[]; selected: string | null; onPick: (id: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  const shapes = useRef(new Map<string, any>()); // eslint-disable-line @typescript-eslint/no-explicit-any
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const onPick = useRef(props.onPick);
  onPick.current = props.onPick;

  useEffect(() => {
    if (!props.clientId) return setError("지도 Client ID 가 설정되지 않았습니다");
    loadSdk(props.clientId)
      .then(() => {
        const n = window.naver.maps;
        map.current = new n.Map(el.current, { center: new n.LatLng(37.5565, 126.99), zoom: 12, scaleControl: true, mapTypeControl: true });
        setReady(true);
      })
      .catch((e: Error) => setError(e.message));
  }, [props.clientId]);

  // 폴리곤 그리기 (목록이 바뀔 때만)
  useEffect(() => {
    if (!ready) return;
    const n = window.naver.maps;
    for (const p of shapes.current.values()) p.setMap(null);
    shapes.current.clear();
    for (const d of props.districts) {
      const color = COLOR.get(d.group) ?? UNKNOWN_GROUP.color;
      const poly = new n.Polygon({
        map: map.current,
        paths: d.rings.map((r) => r.map(([lat, lng]) => new n.LatLng(lat, lng))),
        fillColor: color, fillOpacity: 0.35, strokeColor: color, strokeOpacity: 0.9, strokeWeight: 1, clickable: true,
      });
      n.Event.addListener(poly, "click", () => onPick.current(d.id));
      shapes.current.set(d.id, poly);
    }
  }, [ready, props.districts]);

  // 선택 강조 + 이동
  useEffect(() => {
    if (!ready) return;
    for (const [id, p] of shapes.current) {
      const on = id === props.selected;
      p.setOptions({ strokeWeight: on ? 4 : 1, strokeColor: on ? "#111827" : p.getOptions("fillColor"), fillOpacity: on ? 0.55 : 0.35 });
    }
    const d = props.districts.find((x) => x.id === props.selected);
    if (d) {
      const n = window.naver.maps;
      map.current.setCenter(new n.LatLng(d.center[0], d.center[1]));
      if (map.current.getZoom() < 15) map.current.setZoom(15);
    }
  }, [ready, props.selected, props.districts]);

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      {error && <div className="map-error">{error}</div>}
      <div className="legend">
        {STAGE_GROUPS.map((g) => (
          <span key={g.key}><i style={{ background: g.color }} />{g.label}</span>
        ))}
      </div>
    </div>
  );
}
