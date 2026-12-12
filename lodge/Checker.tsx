import { useEffect, useMemo, useState } from "react";
import { judgeHostel, type Building, type ManualInput, type ParcelFacts, type SideGap, type Signal } from "../src/lib/lodge/hostel";

type Parcel = Omit<ParcelFacts, "manual" | "today"> & { lat: number; lng: number; fetchedAt: string; missing: string[] };

const API = "/lodgelab/api";
const SIGNAL_LABEL: Record<Signal, string> = { green: "충족", yellow: "확인·조건부", red: "부적합", na: "대상 아님" };
const OVERALL_TONE: Record<string, string> = { 가능: "green", "조건부 가능": "yellow", "확인 필요": "yellow", 부적합: "red" };

const manualKey = (pnu: string) => `lodge_manual_${pnu}`;
const loadManual = (pnu: string): ManualInput => {
  try {
    return JSON.parse(localStorage.getItem(manualKey(pnu)) ?? "{}") as ManualInput;
  } catch {
    return {};
  }
};

export function Checker() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [q, setQ] = useState(() => new URLSearchParams(location.search).get("q") ?? "");
  const [parcel, setParcel] = useState<Parcel | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [manual, setManual] = useState<ManualInput>({});
  const [bOverride, setBOverride] = useState<Partial<Building>>({});

  useEffect(() => {
    fetch(`${API}/config`).then((r) => r.json() as Promise<{ authed: boolean }>).then((c) => setAuthed(c.authed)).catch(() => setAuthed(false));
  }, []);

  useEffect(() => {
    if (authed && q && !parcel) void search(q);
    // 첫 진입 시 URL 의 주소로 한 번만 조회
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed]);

  useEffect(() => {
    if (parcel) localStorage.setItem(manualKey(parcel.pnu), JSON.stringify(manual));
  }, [manual, parcel]);

  async function search(text: string) {
    const t = text.trim();
    if (t.length < 4) return setError("주소를 시·구·동·지번까지 적어 주세요.");
    setLoading(true);
    setError("");
    history.replaceState(null, "", `?q=${encodeURIComponent(t)}`);
    try {
      const r = await fetch(`${API}/parcel?q=${encodeURIComponent(t)}`);
      const j = (await r.json()) as { ok: boolean; parcel?: Parcel; reason?: string; detail?: string };
      if (r.status === 401) return setAuthed(false);
      if (!j.ok || !j.parcel) {
        setParcel(null);
        setError(j.reason === "no_match" ? "주소를 찾지 못했습니다. 지번 주소로 다시 시도해 보세요." : j.reason === "no_key" ? "서버에 VWorld 키가 없습니다." : `공공 API 조회에 실패했습니다.${j.detail ? ` (${j.detail})` : ""}`);
        return;
      }
      setParcel(j.parcel);
      setManual(loadManual(j.parcel.pnu));
      setBOverride({});
    } catch {
      setError("조회에 실패했습니다.");
    } finally {
      setLoading(false);
    }
  }

  const facts: ParcelFacts | null = useMemo(() => {
    if (!parcel) return null;
    const base = parcel.building ?? { mainUse: "", totalArea: 0 };
    const building = { ...base, ...Object.fromEntries(Object.entries(bOverride).filter(([, v]) => v !== undefined && v !== "")) } as Building;
    return { ...parcel, building: building.totalArea ? building : undefined, manual };
  }, [parcel, manual, bOverride]);
  const verdict = useMemo(() => (facts ? judgeHostel(facts) : null), [facts]);

  if (authed === null) return <div className="center">불러오는 중…</div>;
  if (!authed) return <Login onDone={() => setAuthed(true)} />;

  return (
    <div className="checker">
      <form
        className="search"
        onSubmit={(e) => {
          e.preventDefault();
          void search(q);
        }}
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="예: 서울 마포구 연남동 257-22 또는 도로명 주소" />
        <button disabled={loading}>{loading ? "조회 중…" : "판정"}</button>
      </form>
      {error && <p className="error">{error}</p>}
      {!parcel && !error && (
        <p className="muted">
          주소를 넣으면 토지이용계획·토지특성·건축물대장을 모아 호스텔 용도변경의 10개 관문을 신호등으로 판정합니다. 배치도 이격처럼 공개 자료에 없는 값은 아래에서 입력하면 바로 반영됩니다.
        </p>
      )}

      {parcel && facts && verdict && (
        <div className="cgrid">
          <section>
            <div className={`overall ${OVERALL_TONE[verdict.overall]}`}>
              <span>종합 판정</span>
              <b>{verdict.overall}</b>
              <small>
                충족 {verdict.counts.green} · 확인 {verdict.counts.yellow} · 부적합 {verdict.counts.red}
                {verdict.counts.na ? ` · 대상 아님 ${verdict.counts.na}` : ""}
              </small>
              <p>{verdict.headline}</p>
            </div>
            {parcel.missing.length > 0 && <p className="callout warn">받지 못한 자료: {parcel.missing.join(", ")}. 해당 관문은 노랑으로 두었습니다.</p>}

            <h3>관문별 판정</h3>
            <ol className="gates">
              {[...verdict.gates]
                .sort((a, b) => order(a.signal) - order(b.signal))
                .map((g) => (
                  <li key={g.id} className={g.signal}>
                    <div className="ghead">
                      <i />
                      <b>{g.label}</b>
                      <span className="tag">{SIGNAL_LABEL[g.signal]}</span>
                      <span className="gsum">{g.summary}</span>
                    </div>
                    {g.detail && <p>{g.detail}</p>}
                    <small>근거 {g.law}</small>
                  </li>
                ))}
            </ol>

            <h3>현장 확인 체크리스트</h3>
            <ul className="check">
              {verdict.checklist.map((c) => (
                <li key={c.label}>
                  <b>{c.label}</b> {c.detail} <small>({c.law})</small>
                </li>
              ))}
            </ul>
            <p className="muted foot">공공 자료 기준의 1차 판정이며 허가 가능 여부의 최종 판단은 관할 구청 건축과·교육지원청이 합니다. 조례 기준은 {facts.sido === "서울특별시" ? "서울특별시" : "서울특별시(참고값)"} 값을 썼습니다.</p>
          </section>

          <aside>
            <h3>필지·건물</h3>
            <table className="facts">
              <tbody>
                <tr><td>주소</td><td>{parcel.address}</td></tr>
                <tr><td>PNU</td><td>{parcel.pnu}</td></tr>
                <tr><td>지역·지구</td><td>{parcel.zones.join(", ") || "미확인"}</td></tr>
                <tr><td>도로접면</td><td>{parcel.roadSide ?? "미확인"}</td></tr>
                <tr><td>토지면적</td><td>{parcel.landArea ? `${parcel.landArea.toLocaleString()}㎡` : "미확인"}</td></tr>
                <tr><td>개별공시지가</td><td>{parcel.officialPrice ? `${parcel.officialPrice.toLocaleString()}원/㎡` : "미확인"}</td></tr>
              </tbody>
            </table>
            <div className="bform">
              <Field label="주용도" value={bOverride.mainUse ?? parcel.building?.mainUse ?? ""} text onChange={(v) => setBOverride((x) => ({ ...x, mainUse: v }))} />
              <Field label="연면적 ㎡" value={bOverride.totalArea ?? parcel.building?.totalArea} onChange={(v) => setBOverride((x) => ({ ...x, totalArea: num(v) }))} />
              <Field label="사용승인일 (YYYYMMDD)" value={bOverride.useAprDay ?? parcel.building?.useAprDay ?? ""} text onChange={(v) => setBOverride((x) => ({ ...x, useAprDay: v }))} />
              <Field label="높이 m" value={bOverride.height ?? parcel.building?.height} onChange={(v) => setBOverride((x) => ({ ...x, height: num(v) }))} />
              <Field label="주차 대수" value={bOverride.parking ?? parcel.building?.parking} onChange={(v) => setBOverride((x) => ({ ...x, parking: num(v) }))} />
            </div>
            {!parcel.building && <p className="muted">건축물대장을 받지 못했습니다. 값을 직접 넣으면 판정에 반영됩니다.</p>}

            <h3>배치도 실측 <small>세움터 현황도·현장</small></h3>
            <SideGaps rows={manual.sideGaps ?? []} onChange={(sideGaps) => setManual((m) => ({ ...m, sideGaps }))} />
            <div className="bform">
              <Field label="실측 도로 폭 m" value={manual.roadWidth} onChange={(v) => setManual((m) => ({ ...m, roadWidth: num(v) }))} />
              <Field label="도로에 붙은 길이 m" value={manual.roadFrontage} onChange={(v) => setManual((m) => ({ ...m, roadFrontage: num(v) }))} />
              <Field label="건축선 이격 m" value={manual.buildingLineGap} onChange={(v) => setManual((m) => ({ ...m, buildingLineGap: num(v) }))} />
              <label className="cb">
                <input type="checkbox" checked={!!manual.relaxedRoadArea} onChange={(e) => setManual((m) => ({ ...m, relaxedRoadArea: e.target.checked }))} />
                구청장이 지정·고시한 4m 도로 완화 지역이고 20실 이하
              </label>
            </div>
            <p className="muted">입력값은 이 브라우저에 필지별로 저장됩니다. 자료 기준 {parcel.fetchedAt.slice(0, 10)}</p>
          </aside>
        </div>
      )}
    </div>
  );
}

const order = (s: Signal) => ({ red: 0, yellow: 1, green: 2, na: 3 })[s];
const num = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));

function Field({ label, value, onChange, text }: { label: string; value: string | number | undefined; onChange: (v: string) => void; text?: boolean }) {
  return (
    <label className="field">
      <span>{label}</span>
      <div className="inp">
        <input type={text ? "text" : "number"} inputMode={text ? undefined : "decimal"} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
      </div>
    </label>
  );
}

function SideGaps({ rows, onChange }: { rows: SideGap[]; onChange: (r: SideGap[]) => void }) {
  const upd = (i: number, patch: Partial<SideGap>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="gaps">
      {rows.length > 0 && (
        <table>
          <thead><tr><th>면</th><th>접한 곳</th><th>이격 m</th><th>도로 폭 m</th><th>창</th><th /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td><input value={r.side} onChange={(e) => upd(i, { side: e.target.value })} /></td>
                <td>
                  <select value={r.kind} onChange={(e) => upd(i, { kind: e.target.value as SideGap["kind"] })}>
                    <option value="lot">인접대지</option>
                    <option value="road">도로</option>
                  </select>
                </td>
                <td><input type="number" step="0.01" value={r.gap} onChange={(e) => upd(i, { gap: Number(e.target.value) })} /></td>
                <td><input type="number" step="0.1" disabled={r.kind !== "road"} value={r.roadWidth ?? ""} onChange={(e) => upd(i, { roadWidth: num(e.target.value) })} /></td>
                <td><input type="checkbox" checked={r.hasOpening !== false} onChange={(e) => upd(i, { hasOpening: e.target.checked })} /></td>
                <td><button type="button" className="x" onClick={() => onChange(rows.filter((_, j) => j !== i))}>×</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" className="add" onClick={() => onChange([...rows, { side: ["상", "하", "좌", "우"][rows.length % 4], kind: "lot", gap: 0 }])}>
        + 면 추가
      </button>
    </div>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  return (
    <form
      className="login"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await fetch(`${API}/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: pw }) });
        if (r.ok) onDone();
        else setErr("비밀번호가 맞지 않습니다.");
      }}
    >
      <h1>호스텔 판정기</h1>
      <p className="muted">공공 API 를 쓰는 기능이라 로그인이 필요합니다. 아파트 지도와 같은 비밀번호입니다.</p>
      <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="비밀번호" autoFocus />
      <button>로그인</button>
      {err && <p className="error">{err}</p>}
    </form>
  );
}
