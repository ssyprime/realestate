import { useCallback, useEffect, useMemo, useState } from "react";
import { BIZ_NAMES, CATEGORIES, type District } from "../src/lib/imjang/districts";
import { STAGE_GROUPS, UNKNOWN_GROUP } from "../src/lib/imjang/stage";
import { getConfig, getDistricts, getNotesIndex, login, Unauthorized, type Config, type DistrictsResponse, type NotesIndex } from "./api";
import { Detail } from "./Detail";
import { MapView } from "./MapView";

const BASE = "/imjang";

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
        else setMsg(r.reason === "wrong_password" ? "비밀번호가 맞지 않습니다" : "로그인하지 못했습니다");
      }}
    >
      <h1>재개발 임장</h1>
      <input type="password" autoFocus placeholder="접속 비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} />
      <button disabled={busy || !pw}>{busy ? "확인 중…" : "접속"}</button>
      {msg && <p className="error">{msg}</p>}
    </form>
  );
}

const idFromUrl = () => {
  const m = location.pathname.match(/\/imjang\/z\/([^/]+)/);
  return m ? decodeURIComponent(m[1]) : null;
};

function Dashboard({ config, onUnauthorized }: { config: Config; onUnauthorized: () => void }) {
  const [data, setData] = useState<DistrictsResponse | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [index, setIndex] = useState<NotesIndex>({});
  const [q, setQ] = useState("");
  const [groups, setGroups] = useState<Set<string>>(new Set());
  // 기본은 정비 관련 대분류만 (주택공급·국토부·기타 사업은 꺼 둠)
  const [cats, setCats] = useState<Set<string>>(new Set(["BZ100", "BZ200", "BZ400"]));
  const [mine, setMine] = useState(false);
  const [openGu, setOpenGu] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(idFromUrl);
  const [refreshing, setRefreshing] = useState(false);

  const fail = useCallback((e: unknown) => {
    if (e instanceof Unauthorized) onUnauthorized();
    else setLoadErr(e instanceof Error ? e.message : String(e));
  }, [onUnauthorized]);

  useEffect(() => {
    getDistricts().then(setData).catch(fail);
    getNotesIndex().then(setIndex).catch(fail);
  }, [fail]);

  useEffect(() => {
    const onPop = () => setSelected(idFromUrl());
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);

  const pick = useCallback((id: string | null) => {
    setSelected(id);
    history.pushState(null, "", id ? `${BASE}/z/${encodeURIComponent(id)}` : `${BASE}/`);
  }, []);

  const all = data?.districts ?? [];
  const filtered = useMemo(() => {
    const words = q.trim().split(/\s+/).filter(Boolean);
    return all.filter(
      (d) =>
        (!groups.size || groups.has(d.group)) &&
        cats.has(d.category) &&
        (!mine || index[d.id]) &&
        words.every((w) => `${d.gu} ${d.name} ${d.stage} ${d.kind}`.includes(w)),
    );
  }, [all, q, groups, cats, mine, index]);

  const byGu = useMemo(() => {
    const m = new Map<string, District[]>();
    for (const d of filtered) m.set(d.gu, [...(m.get(d.gu) ?? []), d]);
    return [...m.entries()];
  }, [filtered]);

  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const d of all) if (cats.has(d.category)) c.set(d.group, (c.get(d.group) ?? 0) + 1);
    return c;
  }, [all, cats]);

  const current = all.find((d) => d.id === selected) ?? null;
  const searching = q.trim().length > 0 || mine;

  return (
    <div className="shell">
      <header>
        <a href={`${BASE}/`} onClick={(e) => { e.preventDefault(); pick(null); }}><strong>재개발 임장</strong></a>
        <span className="sub">
          서울 정비구역 {all.length.toLocaleString()}곳
          {data?.fetchedAt && ` · ${data.fetchedAt.slice(0, 10)} 기준`}
          {data?.stale && " · 최신 갱신 실패, 이전 자료"}
        </span>
        <button
          className="ghost"
          disabled={refreshing}
          onClick={() => {
            setRefreshing(true);
            getDistricts(true).then(setData).catch(fail).finally(() => setRefreshing(false));
          }}
        >
          {refreshing ? "갱신 중…" : "구역 다시 받기"}
        </button>
        <a className="ghost" href="/">처음으로</a>
      </header>
      <div className="body">
        <aside>
          <input className="search" placeholder="구역명·구·단계 검색" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="chips">
            {[...STAGE_GROUPS, UNKNOWN_GROUP].filter((g) => counts.get(g.key)).map((g) => (
              <button
                key={g.key}
                className={groups.has(g.key) ? "on" : ""}
                onClick={() => {
                  const s = new Set(groups);
                  if (s.has(g.key)) s.delete(g.key); else s.add(g.key);
                  setGroups(s);
                }}
              >
                <i style={{ background: g.color }} />{g.label} {counts.get(g.key)}
              </button>
            ))}
          </div>
          <div className="seg">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                className={cats.has(c) ? "on" : ""}
                onClick={() => {
                  const s = new Set(cats);
                  if (s.has(c)) s.delete(c); else s.add(c);
                  setCats(s);
                }}
              >
                {BIZ_NAMES[c]}
              </button>
            ))}
          </div>
          <div className="seg">
            <span className="muted">{filtered.length.toLocaleString()}곳 표시</span>
            <button className={mine ? "on" : ""} onClick={() => setMine(!mine)}>내 기록 {Object.keys(index).length}</button>
          </div>
          {loadErr && <p className="error">{loadErr}</p>}
          {!data && !loadErr && <p className="muted">정비구역을 불러오는 중… (처음엔 서울시 서버에서 받아 오느라 30초쯤 걸릴 수 있어요)</p>}
          <div className="list">
            {byGu.map(([gu, ds]) => {
              const open = searching || openGu.has(gu);
              return (
                <div key={gu} className="gu">
                  <button
                    className="gu-head"
                    onClick={() => {
                      const s = new Set(openGu);
                      if (s.has(gu)) s.delete(gu); else s.add(gu);
                      setOpenGu(s);
                    }}
                  >
                    {open ? "▾" : "▸"} {gu} <small>{ds.length}</small>
                    {ds.some((d) => index[d.id]) && <em>임장 {ds.filter((d) => index[d.id]).length}</em>}
                  </button>
                  {open &&
                    ds.map((d) => (
                      <button key={d.id} className={`item ${d.id === selected ? "on" : ""}`} onClick={() => pick(d.id)}>
                        <i style={{ background: (STAGE_GROUPS.find((g) => g.key === d.group) ?? UNKNOWN_GROUP).color }} />
                        <span>
                          {index[d.id]?.fav && "★ "}
                          {d.name}
                          <small>{d.stage} · {d.kind}</small>
                        </span>
                        {index[d.id] && <em>기록</em>}
                      </button>
                    ))}
                </div>
              );
            })}
          </div>
        </aside>
        <section className="main">
          <MapView clientId={config.naverMapClientId} districts={filtered} selected={selected} onPick={pick} />
          {current && (
            <Detail
              key={current.id}
              district={current}
              onClose={() => pick(null)}
              onSaved={(entry) => setIndex({ ...index, [current.id]: entry })}
              onUnauthorized={onUnauthorized}
            />
          )}
        </section>
      </div>
    </div>
  );
}
