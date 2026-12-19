import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BAND_RANGE, fmtDate, fmtLong, fmtShort, median, mergeWithinRadius, monthly, nearbyLawds, RADII, rank, recentOfferings, summarize, ymdToInt,
  type ComplexStat, type Merged, type RankKey, type Scope,
} from "../src/lib/calc";
import { jeonseForPrice, matchSignal, signals, type SignalFilter } from "../src/lib/rent";
import type { Band, Bundle, IndexFile, Meta, Region, TradeTuple, WeeklyEntry, WeeklyFile } from "../src/lib/types";
import { Detail } from "./Detail";
import { IndexChart } from "./IndexChart";
import { Seg } from "./Seg";
import { WeeklyCard, WeeklyPanel } from "./Weekly";
import { matchIndex, rankWeekly, recentEntries, type WeeklyArea, type WeeklyKind } from "../src/lib/weekly";
import { geocode, getBundle, getConfig, getIndex, getMeta, getRegions, getWeekly, login, logout, Unauthorized, type Config } from "./api";
import { MapView, toPoints } from "./MapView";
import { searchRegions, type Candidate } from "./search";
import { Trend } from "./Trend";
import { readUrl, writeUrl, type UrlState } from "./url";

interface Place {
  region: Region;
  umd: string;
  jibun: string;
}
interface Base {
  lat: number | null;
  lng: number | null;
  note: string;
}

type Tab = "leading" | "volume" | "offer";

export function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    getConfig().then(setConfig).catch(() => setErr("서버에 연결하지 못했습니다"));
  }, []);
  if (err) return <div className="center">{err}</div>;
  if (!config) return <div className="center">불러오는 중…</div>;
  if (!config.authed) return <Login onDone={() => getConfig().then(setConfig)} />;
  return <Dashboard config={config} onUnauthorized={() => setConfig({ ...config, authed: false })} />;
}

function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="login"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await login(pw).catch(() => ({ ok: false, reason: "network" }));
        setBusy(false);
        if (r.ok) onDone();
        else setMsg(r.reason === "wrong_password" ? "비밀번호가 맞지 않습니다" : r.reason === "not_configured" ? "서버에 비밀번호가 설정되지 않았습니다" : "로그인하지 못했습니다");
      }}
    >
      <h1>수도권 아파트 시세 지도</h1>
      <input type="password" autoFocus placeholder="접속 비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} />
      <button disabled={busy || !pw}>{busy ? "확인 중…" : "접속"}</button>
      {msg && <p className="error">{msg}</p>}
    </form>
  );
}

function Dashboard({ config, onUnauthorized }: { config: Config; onUnauthorized: () => void }) {
  const initial = useMemo(() => readUrl(location.search), []);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [query, setQuery] = useState("");
  const [cands, setCands] = useState<Candidate[]>([]);
  const [band, setBand] = useState<Band>(initial.band);
  const [months, setMonths] = useState<6 | 12>(initial.months);
  const [years, setYears] = useState<1 | 2 | 3>(initial.years);
  const [scope, setScope] = useState<Scope | null>(initial.scope);
  const [min5, setMin5] = useState(initial.min5);
  const [rankKey, setRankKey] = useState<RankKey>("median");
  const [sigFilter, setSigFilter] = useState<SignalFilter>("all");
  const [gapMax, setGapMax] = useState<1 | 2 | 3 | 5>(3);
  const [tab, setTab] = useState<Tab>("leading");
  const [base, setBase] = useState<Base | null>(null);
  const [bundles, setBundles] = useState<Map<string, Bundle>>(new Map());
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [focus, setFocus] = useState<[number, number] | null>(null);
  const [showTrend, setShowTrend] = useState(false);
  const [mode, setMode] = useState<"map" | "weekly">(initial.mode);
  const [weekly, setWeekly] = useState<WeeklyFile | null>(null);
  const [indexFile, setIndexFile] = useState<IndexFile | null>(null);
  const [wKind, setWKind] = useState<WeeklyKind>("high");
  const [wArea, setWArea] = useState<WeeklyArea>("all");
  const [wPicked, setWPicked] = useState<number | null>(null);
  const [touring, setTouring] = useState(false);

  const guard = useCallback(
    (e: unknown) => {
      if (e instanceof Unauthorized) onUnauthorized();
      else throw e;
    },
    [onUnauthorized],
  );

  // 처음: meta → regions → URL 의 지역
  useEffect(() => {
    (async () => {
      try {
        const m = await getMeta();
        const rs = await getRegions(m.version);
        setMeta(m);
        setRegions(rs);
        getWeekly(m.version).then(setWeekly).catch(() => {});
        getIndex(m.version).then(setIndexFile).catch(() => {});
        const r = rs.find((x) => x.lawd === initial.lawd);
        if (r) {
          const umd = r.umds.includes(initial.umd) ? initial.umd : "";
          setPlace({ region: r, umd, jibun: umd ? initial.jibun : "" });
          setQuery(`${r.sgg} ${umd} ${umd ? initial.jibun : ""}`.trim());
        }
      } catch (e) {
        if (e instanceof Unauthorized) return onUnauthorized();
        setLoadErr("기준 자료를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.");
      }
    })();
  }, [initial, onUnauthorized]);

  // 주소창 동기화
  useEffect(() => {
    const st: UrlState = { lawd: place?.region.lawd ?? null, umd: place?.umd ?? "", jibun: place?.jibun ?? "", band, months, years, scope, min5, mode };
    writeUrl(st);
  }, [place, band, months, years, scope, min5, mode]);

  // 지역이 바뀌면: 기준 시군구 묶음 + 기준 위치
  useEffect(() => {
    if (!place || !meta) return;
    let alive = true;
    setBase(null);
    setPicked(null);
    setLoading(true);
    (async () => {
      try {
        const b = await getBundle(place.region.lawd, meta.version);
        if (!alive) return;
        setBundles((m) => new Map(m).set(b.meta.lawd, b));
        let next: Base = { lat: null, lng: null, note: "기준 위치 없음: 동을 선택하면 반경을 쓸 수 있습니다" };
        if (place.umd && place.jibun) {
          const g = await geocode({ sido: place.region.sido, sgg: place.region.sgg, umd: place.umd, jibun: place.jibun });
          if (g.ok && g.lat && g.lng) next = { lat: g.lat, lng: g.lng, note: `기준 위치: ${g.address ?? `${place.umd} ${place.jibun}`}${g.grade === "site_approx" ? " 부근(근사)" : ""}` };
        }
        if (next.lat === null && place.umd && b.umdGeo[place.umd]) {
          const [lat, lng] = b.umdGeo[place.umd];
          next = { lat, lng, note: `기준 위치: ${place.umd} 중심(근사)${place.jibun ? ". 지번 좌표를 찾지 못했습니다" : ". 지번을 입력하면 더 정확해집니다"}` };
        }
        if (alive) setBase(next);
      } catch (e) {
        if (alive) {
          try { guard(e); } catch { setLoadErr("지역 자료를 불러오지 못했습니다"); }
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [place, meta, guard]);

  const hasBase = base?.lat != null && base?.lng != null;
  const effScope: Scope = hasBase ? (scope ?? 3) : "sgg";

  // 반경 안 주변 시군구 묶음 받기
  useEffect(() => {
    if (!place || !meta || !hasBase || effScope === "sgg") return;
    const need = nearbyLawds(regions, place.region.lawd, [base!.lat!, base!.lng!], Math.max(effScope, 5)).filter((l) => !bundles.has(l));
    if (!need.length) return;
    let alive = true;
    setLoading(true);
    Promise.allSettled(need.map((l) => getBundle(l, meta.version))).then((rs) => {
      if (!alive) return;
      if (rs.some((r) => r.status === "rejected" && r.reason instanceof Unauthorized)) return onUnauthorized();
      setBundles((m) => {
        const n = new Map(m);
        for (const r of rs) if (r.status === "fulfilled") n.set(r.value.meta.lawd, r.value);
        return n;
      });
      setLoading(false);
    });
    return () => { alive = false; };
  }, [place, meta, regions, base, hasBase, effScope, bundles, onUnauthorized]);

  const asof = meta ? ymdToInt(meta.asof) : 0;

  const merged: Merged | null = useMemo(() => {
    if (!place) return null;
    const own = bundles.get(place.region.lawd);
    if (!own) return null;
    if (effScope === "sgg" || !hasBase) {
      return {
        complexes: own.complexes.map((c) => ({ ...c, lawd: own.meta.lawd, sgg: own.meta.sgg, distKm: NaN })),
        trades: own.trades,
        rents: own.rents ?? [],
        offerings: own.offerings.map((o) => ({ ...o, lawd: own.meta.lawd, sgg: own.meta.sgg, distKm: null })),
        skipped: { complexes: 0, trades: 0 },
        sggs: [own.meta.sgg],
      };
    }
    const lawds = nearbyLawds(regions, place.region.lawd, [base!.lat!, base!.lng!], Math.max(effScope, 5));
    const list = lawds.map((l) => bundles.get(l)).filter((b): b is Bundle => !!b);
    return mergeWithinRadius(list, [base!.lat!, base!.lng!], effScope);
  }, [place, bundles, effScope, hasBase, base, regions]);

  const summary = useMemo(() => (merged && asof ? summarize(merged.complexes, merged.trades, band, asof, months) : null), [merged, asof, band, months]);
  const sigs = useMemo(() => (merged && asof ? signals(merged.trades, merged.rents, band, asof, months) : new Map()), [merged, asof, band, months]);
  const shownStats = useMemo(
    () => (summary ? summary.stats.filter((s) => matchSignal(sigs.get(s.i), sigFilter, gapMax * 10000)) : []),
    [summary, sigs, sigFilter, gapMax],
  );
  const leading = useMemo(() => rank(shownStats, rankKey, min5 ? 5 : 0), [shownStats, rankKey, min5]);
  const volume = useMemo(() => rank(shownStats, "count"), [shownStats]);
  const hasRents = !!merged?.rents.length;
  const jeonseMed = useMemo(() => {
    if (!merged || !summary) return null;
    const xs = merged.rents
      .filter((r) => jeonseForPrice(r) && r[1] >= summary.from && r[1] <= summary.to && r[2] >= BAND_RANGE[band][0] && r[2] < BAND_RANGE[band][1])
      .map((r) => r[4]);
    return median(xs);
  }, [merged, summary, band]);
  const offers = useMemo(() => (merged && asof ? recentOfferings(merged.offerings, asof, years) : []), [merged, asof, years]);
  const trend = useMemo(() => (merged && asof ? monthly(merged.trades, band, asof, 12) : []), [merged, asof, band]);

  const listed = tab === "volume" ? volume : leading;

  // 주간 랭킹
  const weekRecent = useMemo(() => (weekly ? recentEntries(weekly.entries, weekly.asof) : []), [weekly]);
  const weekList = useMemo(
    () => rankWeekly(weekRecent, wKind, wArea, place?.region.lawd ?? null),
    [weekRecent, wKind, wArea, place],
  );
  useEffect(() => { setWPicked(null); setTouring(false); }, [wKind, wArea]);
  const pickWeek = useCallback((k: number) => {
    setWPicked(k);
    const e = weekList[k];
    if (e?.lat != null && e?.lng != null) setFocus([e.lat, e.lng]);
  }, [weekList]);
  // 투어: 위치 있는 상위 5건을 4초마다 차례로
  useEffect(() => {
    if (!touring) return;
    const stops = weekList.map((e, k) => (e.lat !== null ? k : -1)).filter((k) => k >= 0).slice(0, 5);
    if (!stops.length) return setTouring(false);
    let n = 0;
    pickWeek(stops[0]);
    const id = setInterval(() => {
      n++;
      if (n >= stops.length) {
        setTouring(false);
        return;
      }
      pickWeek(stops[n]);
    }, 4000);
    return () => clearInterval(id);
  }, [touring, weekList, pickWeek]);
  const openWeekly = (e: WeeklyEntry) => {
    const r = regions.find((x) => x.lawd === e.lawd);
    if (!r) return;
    setPlace({ region: r, umd: r.umds.includes(e.umd) ? e.umd : "", jibun: "" });
    setQuery(`${r.sgg} ${e.umd}`);
    setBand(e.area100 >= 8000 ? "84" : "59");
    setScope(null);
    setTouring(false);
    setMode("map");
  };

  // 부동산원 주간 지수: 선택 지역에 맞는 시계열
  const idxSale = useMemo(() => (indexFile ? matchIndex(indexFile.sale, place?.region ?? null) : null), [indexFile, place]);
  const idxJeonse = useMemo(() => (indexFile ? matchIndex(indexFile.jeonse, place?.region ?? null) : null), [indexFile, place]);
  const weekPoints = useMemo(
    () => weekList.flatMap((e, k) => (e.lat === null || e.lng === null ? [] : [{ key: `w${k}`, lat: e.lat, lng: e.lng, kind: "rank" as const, label: String(k + 1), title: e.name, tone: (e.prevMax && e.amount >= e.prevMax[0] ? "high" : null) as "high" | null }])),
    [weekList],
  );
  const points = useMemo(() => {
    if (!merged || !summary) return [];
    const active = new Set(shownStats.map((s) => s.i));
    const shown = merged.complexes.map((c, i) => (active.has(i) ? c : { ...c, lat: null, lng: null }));
    return toPoints(shown, leading.map((s) => s.i), offers, sigs);
  }, [merged, summary, shownStats, leading, offers, sigs]);

  const onSearch = (text: string) => {
    setQuery(text);
    setCands(searchRegions(regions, text));
  };
  const choose = (c: Candidate) => {
    setPlace({ region: c.region, umd: c.umd, jibun: c.jibun });
    setQuery(c.label.replace(/ \(전체\)$/, ""));
    setCands([]);
    setScope(null);
  };

  const pickedStat = picked !== null ? summary?.stats.find((s) => s.i === picked) ?? null : null;
  const pickedTrades: TradeTuple[] = picked !== null && summary ? summary.trades.filter((t) => t[0] === picked).sort((a, b) => b[1] - a[1]) : [];

  const pickComplex = (s: ComplexStat) => {
    setPicked(s.i);
    const c = merged?.complexes[s.i];
    if (c?.lat != null && c?.lng != null) setFocus([c.lat, c.lng]);
  };

  return (
    <div className="app">
      <header>
        <strong>수도권 아파트 시세 지도</strong>
        <span className="asof">{meta ? `데이터 기준일 ${meta.asof.replaceAll("-", ".")}` : ""}</span>
        {meta?.dev && <span className="badge warn">시험 데이터</span>}
        <nav className="modes">
          <button className={mode === "map" ? "on" : ""} onClick={() => setMode("map")}>시세 지도</button>
          <button className={mode === "weekly" ? "on" : ""} onClick={() => setMode("weekly")}>이번 주 랭킹</button>
        </nav>
        {config.authMode === "password" && (
          <button className="ghost" onClick={() => logout().then(onUnauthorized)}>로그아웃</button>
        )}
      </header>
      <main>
        <aside>
          <div className="search">
            <input
              placeholder="동 이름이나 지번 주소 (예: 성북구 종암동 123)"
              value={query}
              onChange={(e) => onSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && cands[0] && choose(cands[0])}
            />
            {cands.length > 0 && (
              <ul className="cands">
                {cands.map((c) => (
                  <li key={c.label}><button onClick={() => choose(c)}>{c.label}</button></li>
                ))}
              </ul>
            )}
          </div>
          {loadErr && <p className="error">{loadErr}</p>}
          {mode === "weekly" && (
            <WeeklyPanel
              asof={weekly?.asof ?? null}
              available={!!weekly}
              kind={wKind}
              area={wArea}
              sggName={place?.region.sgg ?? null}
              list={weekList}
              total={weekRecent.length}
              picked={wPicked}
              touring={touring}
              onKind={setWKind}
              onArea={setWArea}
              onPick={(k) => { setTouring(false); pickWeek(k); }}
              onTour={() => setTouring(!touring)}
              onOpen={openWeekly}
            />
          )}
          {mode === "map" && !place && !loadErr && <p className="hint">동 이름만 입력해도 후보가 나옵니다. 주소 전체를 붙여넣어도 됩니다.</p>}
          {mode === "map" && place && (
            <>
              <div className="filters">
                <Seg<Scope>
                  value={effScope}
                  options={[...RADII.map((r) => [r, `${r}km`] as [Scope, string]), ["sgg", "구·시 전체"]]}
                  onChange={setScope}
                  disabled={(v) => v !== "sgg" && !hasBase}
                />
                <div className="row">
                  <Seg<Band> value={band} options={[["59", "59㎡"], ["84", "84㎡"]]} onChange={setBand} />
                  <Seg<6 | 12> value={months} options={[[6, "최근 6개월"], [12, "12개월"]]} onChange={setMonths} />
                </div>
              </div>
              <p className="note">
                {effScope === "sgg" ? `분석 범위: ${place.region.sgg} 전체` : `분석 범위: 반경 ${effScope}km${merged ? `, ${merged.sggs.length}개 시군구` : ""}`}
                {loading && " · 불러오는 중…"}
                <br />
                {base?.note}
                {merged && merged.skipped.trades > 0 && ` · 좌표 없는 단지 ${merged.skipped.complexes}곳(거래 ${merged.skipped.trades}건)은 반경 계산에서 빠졌습니다`}
              </p>
              {summary && (
                <div className="kpis">
                  <div className="kpi big">
                    <span>실거래 최고가</span>
                    <b>{fmtShort(summary.max?.amount)}</b>
                    <small>
                      {summary.max ? `${fmtDate(summary.max.date)} · ${summary.max.floor ?? "-"}층 · ${merged?.complexes[summary.max.complexIndex]?.name ?? ""}` : "-"}
                    </small>
                  </div>
                  <div className="kpi big"><span>실거래 중위값</span><b>{fmtShort(summary.median)}</b><small>거래 금액의 중앙값</small></div>
                  <div className="kpi"><span>평균</span><b>{fmtShort(summary.mean)}</b></div>
                  <div className="kpi"><span>거래 건수</span><b>{summary.count.toLocaleString("ko-KR")}건</b></div>
                  <div className="kpi"><span>신규 분양 {years}년</span><b>{offers.length}개</b></div>
                  <div className="kpi"><span>전세 중위</span><b>{hasRents ? fmtShort(jeonseMed) : "-"}</b></div>
                  <div className="kpi"><span>전세가율</span><b>{jeonseMed !== null && summary.median ? `${Math.round((jeonseMed / summary.median) * 100)}%` : "-"}</b></div>
                  <div className="kpi"><span>갭(중위)</span><b>{jeonseMed !== null && summary.median !== null ? fmtShort(summary.median - jeonseMed) : "-"}</b></div>
                </div>
              )}
              {summary && (
                <p className="fine">
                  전용 {band}㎡대 · 최근 {months}개월 ({fmtDate(summary.from)} ~ {fmtDate(summary.to)}) · 단지 {summary.stats.length}곳 · 취소 거래 제외 · 출처: 국토교통부 실거래가 공개시스템
                </p>
              )}
              <nav className="tabs">
                <button className={tab === "leading" ? "on" : ""} onClick={() => setTab("leading")}>리딩단지</button>
                <button className={tab === "volume" ? "on" : ""} onClick={() => setTab("volume")}>거래량 상위</button>
                <button className={tab === "offer" ? "on" : ""} onClick={() => setTab("offer")}>신규 분양 {offers.length}</button>
              </nav>
              {tab === "leading" && (
                <div className="row">
                  <Seg<RankKey> value={rankKey} options={[["median", "중위가"], ["max", "최고가"], ["count", "거래량"]]} onChange={setRankKey} />
                  <label className="toggle"><input type="checkbox" checked={min5} onChange={(e) => setMin5(e.target.checked)} /> 5건 이상만</label>
                </div>
              )}
              {(tab === "leading" || tab === "volume") && (
                <div className="signals">
                  <Seg<SignalFilter>
                    value={sigFilter}
                    options={[["all", "전체"], ["high", "신고가"], ["drop", "고점 -10%↓"], ["ratio", "전세가율 70%↑"], ["gap", "갭 이하"]]}
                    onChange={setSigFilter}
                    disabled={(v) => !hasRents && (v === "ratio" || v === "gap")}
                  />
                  {sigFilter === "gap" && <Seg<1 | 2 | 3 | 5> value={gapMax} options={[[1, "1억"], [2, "2억"], [3, "3억"], [5, "5억"]]} onChange={setGapMax} />}
                  <p className="legend">
                    <i className="tone-high" />신고가(최근 30일) <i className="tone-drop" />같은 평형 고점 대비 −10% 이하 <i className="tone-ratio" />전세가율 70% 이상
                  </p>
                </div>
              )}
              {tab === "offer" && <Seg<1 | 2 | 3> value={years} options={[[1, "최근 1년"], [2, "2년"], [3, "3년"]]} onChange={setYears} />}
              {(tab === "leading" || tab === "volume") && (
                <ol className="list">
                  {listed.map((s, k) => {
                    const c = merged?.complexes[s.i];
                    return (
                      <li key={s.i} className={picked === s.i ? "sel" : ""} onClick={() => pickComplex(s)}>
                        <span className="no">{k + 1}</span>
                        <div className="body">
                          <div className="title">
                            <b>{s.name}</b>
                            <span className="amt">{fmtShort(tab === "leading" && rankKey === "max" ? s.max?.amount : s.median)}</span>
                          </div>
                          <div className="sub">
                            {c?.sgg} {s.umd}
                            {c && Number.isFinite(c.distKm) ? ` · ${c.distKm.toFixed(1)}km` : ""}
                            {s.buildYear ? ` · ${s.buildYear}년` : ""}
                            {s.sample !== "ok" && <span className="badge">{s.sample === "insufficient" ? "표본부족" : "표본 적음"}</span>}
                          </div>
                          <div className="sub">
                            중위 {fmtShort(s.median)} · 평균 {fmtShort(s.mean)} · 최고 {fmtShort(s.max?.amount)} ({fmtDate(s.max?.date)}) · {s.count}건
                          </div>
                        </div>
                      </li>
                    );
                  })}
                  {!listed.length && <li className="empty">조건에 맞는 거래가 없습니다</li>}
                </ol>
              )}
              {tab === "offer" && (
                <ol className="list">
                  {offers.map((o) => (
                    <li key={o.noticeNo} onClick={() => o.lat != null && o.lng != null && setFocus([o.lat, o.lng])}>
                      <span className="no offer">분양</span>
                      <div className="body">
                        <div className="title"><b>{o.name}</b><span className="sub">{o.noticeDate}</span></div>
                        <div className="sub">
                          {o.address}{o.distKm != null ? ` · ${o.distKm.toFixed(1)}km` : ""}
                          {o.totalUnits ? ` · ${o.totalUnits.toLocaleString("ko-KR")}세대` : ""}
                          {o.moveIn ? ` · 입주 ${o.moveIn.slice(0, 4)}.${o.moveIn.slice(4, 6)}` : ""}
                        </div>
                        {o.models.length > 0 && (
                          <table className="models">
                            <thead><tr><th>주택형</th><th>분양가(최고)</th><th>세대</th><th>경쟁률</th></tr></thead>
                            <tbody>
                              {o.models.map((m) => (
                                <tr key={m.type}>
                                  <td>{m.type}</td><td>{fmtLong(m.topAmount)}</td><td>{m.households ?? "-"}</td>
                                  <td>{m.compRate != null ? `${m.compRate.toFixed(2)} : 1` : "-"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    </li>
                  ))}
                  {!offers.length && <li className="empty">최근 {years}년 안에 공고된 아파트 분양이 없습니다</li>}
                  <li className="fine">아파트 일반분양 · 모집공고일 기준 · 출처: 한국부동산원 청약홈</li>
                </ol>
              )}
            </>
          )}
        </aside>
        <section className="mapcol">
          <MapView
            clientId={config.naverMapClientId}
            center={mode === "weekly" ? null : hasBase ? [base!.lat!, base!.lng!] : place?.region.c ?? null}
            radiusKm={mode === "weekly" || effScope === "sgg" ? null : effScope}
            points={mode === "weekly" ? weekPoints : points}
            focus={focus}
            onPick={(key) => {
              if (key.startsWith("w")) {
                setTouring(false);
                pickWeek(Number(key.slice(1)));
              } else if (key.startsWith("c") && summary) {
                const st = summary.stats.find((s) => s.i === Number(key.slice(1)));
                if (st) pickComplex(st);
              }
            }}
          />
          {mode === "weekly" && wPicked !== null && weekList[wPicked] && (
            <WeeklyCard e={weekList[wPicked]} rank={wPicked + 1} onClose={() => { setWPicked(null); setTouring(false); }} />
          )}
          {mode === "map" && pickedStat && merged && (
            <Detail
              stat={pickedStat}
              trades={merged.trades}
              rents={merged.rents}
              hasRents={hasRents}
              asof={asof}
              months={months}
              windowTrades={pickedTrades}
              onClose={() => setPicked(null)}
            />
          )}
          {(mode === "map" ? !!place : !!indexFile) && (
            <div className={`trend-panel ${showTrend ? "open" : ""}`}>
              <button className="trend-head" onClick={() => setShowTrend(!showTrend)}>
                {mode === "map" ? (
                  <>가격·거래량 추이 <small>전용 {band}㎡대 · 최근 12개월 · 표본 {trend.reduce((s, p) => s + p.count, 0).toLocaleString("ko-KR")}건{indexFile ? " · 부동산원 주간 지수" : ""}</small></>
                ) : (
                  <>부동산원 주간 지수 <small>{idxSale?.name ?? ""}</small></>
                )}
                <span>{showTrend ? "접기" : "펼치기"}</span>
              </button>
              {showTrend && indexFile && (
                <div className="idx-block">
                  <h4>주간 아파트 가격지수 <small>{idxSale?.name ?? "-"} · <i className="sw sale" />매매 <i className="sw jeonse" />전세 · 출처: 한국부동산원</small></h4>
                  <IndexChart sale={idxSale} jeonse={idxJeonse} />
                </div>
              )}
              {showTrend && mode === "map" && (
                <>
                  <Trend points={trend} provisional={meta?.provisionalMonths ?? []} windowMonths={months} />
                  <p className="fine">점선 막대: 신고기한(계약 후 30일) 전이라 건수가 덜 찬 달 · 음영: 매매 필터 기간 · 선: 월별 중위가</p>
                </>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
