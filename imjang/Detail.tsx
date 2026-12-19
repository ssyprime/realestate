import { useEffect, useMemo, useRef, useState } from "react";
import type { District } from "../src/lib/imjang/districts";
import { computeProfit } from "../src/lib/imjang/profit";
import { LAW_LABEL, STAGE_GROUPS, STEPS, UNKNOWN_GROUP } from "../src/lib/imjang/stage";
import { HOUSE_LABEL, type Deal, type DealMode, type HouseType } from "../src/lib/imjang/trades";
import { getNote, getTrades, putNote, Unauthorized, type NotesIndex } from "./api";
import { emptyNote, emptyProperty, type Note, type Property, type UnitPlan } from "./note";

type Tab = "zone" | "props" | "trades";

const man = (v: number | null | undefined) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return "-";
  const eok = Math.trunc(v / 10000), rest = Math.round(v % 10000);
  if (!eok) return `${rest.toLocaleString()}만`;
  return rest ? `${eok}억 ${Math.abs(rest).toLocaleString()}만` : `${eok}억`;
};
const won = (v: number | null | undefined) => (v === null || v === undefined ? "-" : man(Math.round(v / 10000)));
const numOrNull = (s: string) => {
  const t = s.replace(/,/g, "").trim();
  if (!t) return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : null;
};

function Num(props: { label: string; value: number | null; unit?: string; onChange: (v: number | null) => void; hint?: string }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <div className="inp">
        <input inputMode="decimal" value={props.value ?? ""} onChange={(e) => props.onChange(numOrNull(e.target.value))} />
        {props.unit && <em>{props.unit}</em>}
      </div>
      {props.hint && <small>{props.hint}</small>}
    </label>
  );
}
function Text(props: { label: string; value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      {props.rows ? (
        <textarea rows={props.rows} value={props.value} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)} />
      ) : (
        <input value={props.value} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)} />
      )}
    </label>
  );
}

export function Detail(props: {
  district: District;
  onClose: () => void;
  onSaved: (entry: NotesIndex[string]) => void;
  onUnauthorized: () => void;
}) {
  const d = props.district;
  const [tab, setTab] = useState<Tab>("zone");
  const [note, setNote] = useState<Note | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const group = STAGE_GROUPS.find((g) => g.key === d.group) ?? UNKNOWN_GROUP;

  useEffect(() => {
    getNote(d.id)
      .then((n) => setNote(n ? { ...emptyNote(d.name, d.gu), ...n } : emptyNote(d.name, d.gu)))
      .catch((e) => (e instanceof Unauthorized ? props.onUnauthorized() : setMsg(String(e.message ?? e))));
  }, [d.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const edit = (patch: Partial<Note>) => {
    setNote((n) => (n ? { ...n, ...patch } : n));
    setDirty(true);
  };

  const save = async () => {
    if (!note) return;
    setSaving(true);
    try {
      const r = await putNote(d.id, { ...note, name: d.name, gu: d.gu });
      setDirty(false);
      setMsg(`저장했습니다 (${new Date(r.updatedAt).toLocaleTimeString()})`);
      props.onSaved({ name: d.name, gu: d.gu, updatedAt: r.updatedAt, fav: note.fav, count: note.properties.length });
    } catch (e) {
      if (e instanceof Unauthorized) props.onUnauthorized();
      else setMsg(`저장 실패: ${e instanceof Error ? e.message : e}`);
    } finally {
      setSaving(false);
    }
  };

  const step = note?.step ?? d.step;

  return (
    <div className="detail">
      <div className="d-head">
        <div>
          <h2>
            <button className="star" title="관심 구역" onClick={() => note && edit({ fav: !note.fav })}>{note?.fav ? "★" : "☆"}</button>
            {d.name}
          </h2>
          <p>
            <span className="pill" style={{ background: group.color }}>{group.label}</span> {d.stage} · {d.gu} · {d.kind} · {LAW_LABEL[d.law]}
            {d.areaSqm && ` · ${d.areaSqm.toLocaleString()}㎡ (${Math.round(d.areaSqm / 3.3058).toLocaleString()}평)`}
          </p>
        </div>
        <div className="d-actions">
          <button className="primary" disabled={!dirty || saving} onClick={save}>{saving ? "저장 중…" : dirty ? "저장" : "저장됨"}</button>
          <button className="ghost" onClick={props.onClose}>닫기</button>
        </div>
      </div>
      {msg && <p className="muted">{msg}</p>}
      <div className="tabs">
        {([["zone", "구역 분석"], ["props", `매물 분석${note?.properties.length ? ` ${note.properties.length}` : ""}`], ["trades", "실거래"]] as const).map(([k, l]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
        ))}
        <a className="ext" href={`https://map.naver.com/p/search/${encodeURIComponent(`${d.gu} ${d.name.replace(/\(.*?\)/g, "")}`)}`} target="_blank" rel="noreferrer">네이버지도</a>
        <a className="ext" href={`https://fin.land.naver.com/map?center=${d.center[1]}-${d.center[0]}&zoom=16`} target="_blank" rel="noreferrer">네이버부동산</a>
      </div>
      {!note ? (
        <p className="muted">불러오는 중…</p>
      ) : tab === "zone" ? (
        <ZoneTab d={d} note={note} step={step} edit={edit} />
      ) : tab === "props" ? (
        <PropsTab note={note} edit={edit} />
      ) : (
        <TradesTab d={d} onUnauthorized={props.onUnauthorized} />
      )}
    </div>
  );
}

function ZoneTab({ d, note, step, edit }: { d: District; note: Note; step: number | null; edit: (p: Partial<Note>) => void }) {
  return (
    <div className="grid2">
      <div>
        <h3>사업 단계 <small>{LAW_LABEL[d.law]} · 원본 기준 {d.step ?? "?"}단계</small></h3>
        <ol className="steps">
          {STEPS[d.law].map((s, i) => (
            <li key={s} className={step && i + 1 <= step ? "done" : ""} onClick={() => edit({ step: i + 1 })}>
              <b>{i + 1}</b> {s}
            </li>
          ))}
        </ol>
        <p className="muted">단계를 누르면 내가 확인한 단계로 기록됩니다.{d.notice && ` 고시번호 ${d.notice}`}</p>
      </div>
      <div>
        <h3>구역 정보</h3>
        <div className="row2">
          <Text label="임장일" value={note.visitedAt} placeholder="2026-12-20" onChange={(v) => edit({ visitedAt: v })} />
          <Text label="권리산정기준일" value={note.rightsDate} onChange={(v) => edit({ rightsDate: v })} />
          <Num label="토지등소유자" unit="명" value={note.owners} onChange={(v) => edit({ owners: v })} />
          <Num label="동의율" unit="%" value={note.consentPct} onChange={(v) => edit({ consentPct: v })} />
          <Num label="예상 세대수" unit="세대" value={note.households} onChange={(v) => edit({ households: v })} />
          <Num label="비례율" unit="%" value={note.ratioPct} onChange={(v) => edit({ ratioPct: v })} hint="모르면 비워 두면 100%로 계산" />
        </div>
        <Text label="선정 이유·지역 소개" rows={3} value={note.reason} onChange={(v) => edit({ reason: v })} />
        <Text label="중개사 인터뷰" rows={4} value={note.interviews} onChange={(v) => edit({ interviews: v })} />
        <Text label="임장 결론·남은 질문" rows={3} value={note.conclusion} onChange={(v) => edit({ conclusion: v })} />
        <Text label="참고 링크 (한 줄에 하나)" rows={2} value={note.links} onChange={(v) => edit({ links: v })} />
        {note.links.split("\n").filter((l) => /^https?:\/\//.test(l.trim())).map((l) => (
          <a key={l} className="link" href={l.trim()} target="_blank" rel="noreferrer">{l.trim()}</a>
        ))}
      </div>
    </div>
  );
}

function PropsTab({ note, edit }: { note: Note; edit: (p: Partial<Note>) => void }) {
  const [open, setOpen] = useState<number | null>(note.properties.length ? 0 : null);
  const setPlan = (i: number, patch: Partial<UnitPlan>) => edit({ plans: note.plans.map((p, k) => (k === i ? { ...p, ...patch } : p)) });
  const setProp = (i: number, patch: Partial<Property>) => edit({ properties: note.properties.map((p, k) => (k === i ? { ...p, ...patch } : p)) });
  return (
    <div>
      <h3>A. 조합 분양 정보 <small>비례율 {note.ratioPct ?? 100}% (구역 분석 탭에서 수정)</small></h3>
      <table className="edit">
        <thead><tr><th>평형·타입</th><th>조합원 분양가(만원)</th><th>입주 후 예상시세(만원)</th><th /></tr></thead>
        <tbody>
          {note.plans.map((p, i) => (
            <tr key={i}>
              <td><input value={p.type} onChange={(e) => setPlan(i, { type: e.target.value })} placeholder="59A" /></td>
              <td><input inputMode="numeric" value={p.memberPrice ?? ""} onChange={(e) => setPlan(i, { memberPrice: numOrNull(e.target.value) })} /></td>
              <td><input inputMode="numeric" value={p.expected ?? ""} onChange={(e) => setPlan(i, { expected: numOrNull(e.target.value) })} /></td>
              <td><button className="x" onClick={() => edit({ plans: note.plans.filter((_, k) => k !== i) })}>삭제</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="add" onClick={() => edit({ plans: [...note.plans, { type: "", memberPrice: null, expected: null }] })}>+ 평형 추가</button>

      <h3>B. 매물 <small>감정가가 없으면 공시가 × 1.8로 추정</small></h3>
      <table className="props">
        <thead><tr><th>주소</th><th>평가</th><th>매가</th><th>전세</th><th>갭</th><th>권리가액</th><th>분담금</th><th>예상수익</th><th>수익률</th></tr></thead>
        <tbody>
          {note.properties.map((p, i) => {
            const plan = note.plans.find((x) => x.type && x.type === p.plan);
            const r = p.salePrice
              ? computeProfit({
                  salePrice: p.salePrice * 1e4, officialPrice: p.officialPrice !== null ? p.officialPrice * 1e4 : null,
                  appraisal: p.appraisal !== null ? p.appraisal * 1e4 : null, ratioPct: note.ratioPct,
                  memberPrice: plan?.memberPrice != null ? plan.memberPrice * 1e4 : null, deposit: p.jeonse !== null ? p.jeonse * 1e4 : null,
                  expectedValue: plan?.expected != null ? plan.expected * 1e4 : null,
                })
              : null;
            return (
              <tr key={i} className={open === i ? "on" : ""} onClick={() => setOpen(open === i ? null : i)}>
                <td>{p.address || "(주소 없음)"} <small>{p.kind}</small></td>
                <td className={p.verdict === "좋음" ? "good" : p.verdict === "안좋음" ? "bad" : ""}>{p.verdict || "-"}</td>
                <td>{man(p.salePrice)}</td>
                <td>{man(p.jeonse)}</td>
                <td>{p.salePrice !== null && p.jeonse !== null ? man(p.salePrice - p.jeonse) : "-"}</td>
                <td>{won(r?.rightsValue)}{r?.appraisalEstimated && <small> 추정</small>}</td>
                <td>{won(r?.contribution)}</td>
                <td className={r?.profit != null && r.profit < 0 ? "bad" : "good"}>{won(r?.profit)}</td>
                <td>{r?.roiPct != null ? `${r.roiPct}%` : "-"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button
        className="add"
        onClick={() => {
          edit({ properties: [...note.properties, emptyProperty()] });
          setOpen(note.properties.length);
        }}
      >
        + 매물 추가
      </button>
      {open !== null && note.properties[open] && (
        <PropertyEditor
          p={note.properties[open]}
          plans={note.plans}
          ratioPct={note.ratioPct}
          onChange={(patch) => setProp(open, patch)}
          onDelete={() => {
            edit({ properties: note.properties.filter((_, k) => k !== open) });
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}

function PropertyEditor(props: { p: Property; plans: UnitPlan[]; ratioPct: number | null; onChange: (p: Partial<Property>) => void; onDelete: () => void }) {
  const { p } = props;
  const plan = props.plans.find((x) => x.type && x.type === p.plan);
  const r = p.salePrice
    ? computeProfit({
        salePrice: p.salePrice * 1e4, officialPrice: p.officialPrice !== null ? p.officialPrice * 1e4 : null,
        appraisal: p.appraisal !== null ? p.appraisal * 1e4 : null, ratioPct: props.ratioPct,
        memberPrice: plan?.memberPrice != null ? plan.memberPrice * 1e4 : null, deposit: p.jeonse !== null ? p.jeonse * 1e4 : null,
        expectedValue: plan?.expected != null ? plan.expected * 1e4 : null,
      })
    : null;
  return (
    <div className="editor grid2">
      <div>
        <div className="row2">
          <Text label="주소" value={p.address} onChange={(v) => props.onChange({ address: v })} placeholder="상도동 279-80" />
          <label className="field">
            <span>종류</span>
            <select value={p.kind} onChange={(e) => props.onChange({ kind: e.target.value })}>
              {["빌라", "단독", "다가구", "상가", "토지", "아파트", "기타"].map((k) => <option key={k}>{k}</option>)}
            </select>
          </label>
          <Num label="전용면적" unit="㎡" value={p.areaSqm} onChange={(v) => props.onChange({ areaSqm: v })} />
          <Num label="대지지분" unit="㎡" value={p.landSqm} onChange={(v) => props.onChange({ landSqm: v })} />
          <Num label="매가" unit="만원" value={p.salePrice} onChange={(v) => props.onChange({ salePrice: v })} />
          <Num label="전세" unit="만원" value={p.jeonse} onChange={(v) => props.onChange({ jeonse: v })} />
          <Num label="공시가" unit="만원" value={p.officialPrice} onChange={(v) => props.onChange({ officialPrice: v })} />
          <Num label="감정가" unit="만원" value={p.appraisal} onChange={(v) => props.onChange({ appraisal: v })} hint="모르면 비움" />
          <label className="field">
            <span>신청 평형</span>
            <select value={p.plan} onChange={(e) => props.onChange({ plan: e.target.value })}>
              <option value="">(선택)</option>
              {props.plans.filter((x) => x.type).map((x) => <option key={x.type}>{x.type}</option>)}
            </select>
          </label>
          <label className="field">
            <span>평가</span>
            <select value={p.verdict} onChange={(e) => props.onChange({ verdict: e.target.value as Property["verdict"] })}>
              {["", "좋음", "보통", "안좋음"].map((k) => <option key={k} value={k}>{k || "(없음)"}</option>)}
            </select>
          </label>
        </div>
        <Text label="메모" rows={3} value={p.memo} onChange={(v) => props.onChange({ memo: v })} />
        <button className="x" onClick={props.onDelete}>이 매물 삭제</button>
      </div>
      <div>
        <h3>수익 계산</h3>
        {!r ? (
          <p className="muted">매가를 넣으면 계산합니다.</p>
        ) : (
          <table className="pl">
            <tbody>
              <tr><td>감정가{r.appraisalEstimated && " (공시가×1.8 추정)"}</td><td>{won(r.appraisal)}</td></tr>
              <tr><td>권리가액 = 감정가 × 비례율 {props.ratioPct ?? 100}%</td><td>{won(r.rightsValue)}</td></tr>
              <tr><td>프리미엄 = 매가 − 권리가액</td><td>{won(r.premium)}</td></tr>
              <tr><td>분담금 = 조합원분양가 − 권리가액</td><td>{won(r.contribution)}</td></tr>
              <tr><td>실투자금 = 매가 − 전세</td><td>{won(r.cashIn)}</td></tr>
              <tr className="sum"><td>총투자금 = 매가 + 분담금</td><td>{won(r.totalCost)}</td></tr>
              <tr><td>예상시세 ({p.plan || "평형 미선택"})</td><td>{man(plan?.expected)}</td></tr>
              <tr className="sum"><td>예상수익 · 수익률(실투자 대비)</td><td>{won(r.profit)} · {r.roiPct ?? "-"}%</td></tr>
              {r.after && (
                <>
                  <tr><td>취득세 1.1% + 이주비이자(감정가 40%, 5%, 5년)</td><td>{won(r.after.acquisitionTax + r.after.relocationInterest)}</td></tr>
                  <tr><td>양도세(차익 30% 가정)</td><td>{won(r.after.tax)}</td></tr>
                  <tr className="sum"><td>세후 순수익 · 순수익률</td><td>{won(r.after.net)} · {r.after.netRoiPct ?? "-"}%</td></tr>
                </>
              )}
            </tbody>
          </table>
        )}
        {!plan && props.plans.length > 0 && <p className="muted">신청 평형을 고르면 분담금과 수익이 계산됩니다.</p>}
        {!props.plans.length && <p className="muted">A에 조합 분양 정보를 넣으면 분담금과 수익이 계산됩니다.</p>}
      </div>
    </div>
  );
}

function recentYms(n: number): string[] {
  const d = new Date(Date.now() + 9 * 3600_000);
  let y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.push(`${y}${String(m).padStart(2, "0")}`);
    m--;
    if (!m) { m = 12; y--; }
  }
  return out;
}

/** "사당동 419-1 일대" → "사당동" */
export function umdOf(name: string): string | null {
  const m = name.replace(/\(.*?\)/g, " ").match(/([가-힣]+\d*(?:동|가))(?=\s|\d|$)/);
  return m ? m[1].replace(/\d+(동)$/, "$1") : null;
}

function TradesTab({ d, onUnauthorized }: { d: District; onUnauthorized: () => void }) {
  const [type, setType] = useState<HouseType>(d.law === "binjip" ? "rh" : "rh");
  const [mode, setMode] = useState<DealMode>("sale");
  const [months, setMonths] = useState(12);
  const umd = umdOf(d.name);
  const [onlyUmd, setOnlyUmd] = useState(!!umd);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [state, setState] = useState("");
  const run = useRef(0);

  useEffect(() => {
    const id = ++run.current;
    setDeals([]);
    const yms = recentYms(months);
    let done = 0;
    const errors: string[] = [];
    setState(`불러오는 중… 0/${yms.length}`);
    (async () => {
      const queue = [...yms];
      const worker = async () => {
        while (queue.length && id === run.current) {
          const ym = queue.shift()!;
          try {
            const r = await getTrades(d.guCode, ym, type, mode);
            if (id === run.current) setDeals((x) => [...x, ...r.deals]);
          } catch (e) {
            if (e instanceof Unauthorized) return onUnauthorized();
            errors.push(e instanceof Error ? e.message : String(e));
          }
          done++;
          if (id === run.current) setState(`불러오는 중… ${done}/${yms.length}`);
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      if (id === run.current) setState(errors.length ? `일부 실패: ${errors[0]}` : "");
    })();
  }, [d.guCode, type, mode, months]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(
    () => deals.filter((x) => !onlyUmd || !umd || x.umd === umd).sort((a, b) => b.date.localeCompare(a.date)),
    [deals, onlyUmd, umd],
  );
  const perPyeong = (x: Deal) => {
    const base = type === "rh" || type === "sh" ? x.land : x.area;
    const v = mode === "sale" ? x.price : x.deposit;
    return base && v ? Math.round(v / (base / 3.3058)) : null;
  };

  const csv = () => {
    const head = ["계약일", "법정동", "지번", "이름", "전용(연면적)㎡", "대지㎡", "층", "건축년도", mode === "sale" ? "거래가(만원)" : "보증금(만원)", "월세(만원)"];
    const rows = shown.map((x) => [x.date, x.umd, x.jibun, x.name, x.area, x.land, x.floor, x.built, mode === "sale" ? x.price : x.deposit, x.monthly]);
    const text = [head, ...rows].map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv" }));
    a.download = `${d.gu}_${umd ?? ""}_${HOUSE_LABEL[type]}_${mode === "sale" ? "매매" : "전월세"}.csv`;
    a.click();
  };

  return (
    <div>
      <div className="toolbar">
        <div className="seg">
          {(Object.keys(HOUSE_LABEL) as HouseType[]).map((t) => (
            <button key={t} className={t === type ? "on" : ""} onClick={() => setType(t)}>{HOUSE_LABEL[t]}</button>
          ))}
        </div>
        <div className="seg">
          <button className={mode === "sale" ? "on" : ""} onClick={() => setMode("sale")}>매매</button>
          <button className={mode === "rent" ? "on" : ""} onClick={() => setMode("rent")}>전월세</button>
        </div>
        <select value={months} onChange={(e) => setMonths(Number(e.target.value))}>
          {[3, 6, 12, 24, 36].map((m) => <option key={m} value={m}>최근 {m}개월</option>)}
        </select>
        {umd && (
          <label className="check"><input type="checkbox" checked={onlyUmd} onChange={(e) => setOnlyUmd(e.target.checked)} /> {umd}만</label>
        )}
        <button className="ghost dark" onClick={csv} disabled={!shown.length}>엑셀(CSV)</button>
      </div>
      <p className="muted">{d.gu} 전체 {deals.length.toLocaleString()}건 중 {shown.length.toLocaleString()}건 {state && `· ${state}`}</p>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>계약일</th><th>동·지번</th><th>이름</th><th>{type === "sh" ? "연면적" : "전용"}</th><th>대지</th><th>층</th><th>건축</th>
              <th>{mode === "sale" ? "거래가" : "보증금"}</th>{mode === "rent" && <th>월세</th>}<th>{type === "rh" || type === "sh" ? "대지 평당" : "전용 평당"}</th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, 500).map((x, i) => (
              <tr key={i}>
                <td>{x.date}</td><td>{x.umd} {x.jibun}</td><td>{x.name}</td><td>{x.area ?? "-"}</td><td>{x.land ?? "-"}</td>
                <td>{x.floor ?? "-"}</td><td>{x.built ?? "-"}</td><td>{man(mode === "sale" ? x.price : x.deposit)}</td>
                {mode === "rent" && <td>{x.monthly ? `${x.monthly}만` : "-"}</td>}
                <td>{man(perPyeong(x))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length > 500 && <p className="muted">앞의 500건만 표시합니다. 전체는 CSV로 받으세요.</p>}
    </div>
  );
}
