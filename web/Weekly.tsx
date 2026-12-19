import { fmtDate, fmtLong, fmtShort } from "../src/lib/calc";
import type { WeeklyEntry } from "../src/lib/types";
import { Seg } from "./Seg";
import { changePct, vsPeakPct, type WeeklyArea, type WeeklyKind } from "../src/lib/weekly";

const sign = (v: number | null) => (v === null ? "-" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`);

/** 왼쪽 패널: 이번 주 새로 공개된 거래 랭킹 */
export function WeeklyPanel(props: {
  asof: string | null;
  available: boolean;
  kind: WeeklyKind;
  area: WeeklyArea;
  sggName: string | null;
  list: WeeklyEntry[];
  total: number;
  picked: number | null;
  touring: boolean;
  onKind: (k: WeeklyKind) => void;
  onArea: (a: WeeklyArea) => void;
  onPick: (k: number) => void;
  onTour: () => void;
  onOpen: (e: WeeklyEntry) => void;
}) {
  if (!props.available) {
    return <p className="hint">주간 랭킹 자료가 아직 없습니다. 새 배치가 하루 이상 돌면 '새로 공개된 거래'가 쌓이기 시작합니다.</p>;
  }
  return (
    <>
      <div className="filters">
        <Seg<WeeklyKind> value={props.kind} options={[["high", "신고가"], ["up", "상승률"], ["down", "하락률"], ["top", "고가 거래"]]} onChange={props.onKind} />
        <Seg<WeeklyArea>
          value={props.area}
          options={[["all", "수도권"], ["서울", "서울"], ["경기", "경기"], ["인천", "인천"], ["sgg", props.sggName ?? "선택 지역"]]}
          onChange={props.onArea}
          disabled={(v) => v === "sgg" && !props.sggName}
        />
      </div>
      <div className="row">
        <p className="note">최근 7일 새로 공개된 매매 {props.total.toLocaleString("ko-KR")}건 중 상위 {props.list.length}</p>
        <button className="tour-btn" disabled={!props.list.some((e) => e.lat !== null)} onClick={props.onTour}>
          {props.touring ? "투어 멈춤" : "▶ 이번 주 투어"}
        </button>
      </div>
      <ol className="list">
        {props.list.map((e, k) => (
          <li key={`${e.lawd}${e.name}${e.amount}${k}`} className={props.picked === k ? "sel" : ""} onClick={() => props.onPick(k)}>
            <span className="no">{k + 1}</span>
            <div className="body">
              <div className="title">
                <b>{e.name}</b>
                <span className="amt">{fmtShort(e.amount)}</span>
              </div>
              <div className="sub">
                {e.sgg} {e.umd} · 전용 {(e.area100 / 100).toFixed(1)}㎡ · {e.floor ?? "-"}층 · 계약 {fmtDate(e.ymd)}
              </div>
              <div className="sub">
                직전 {e.prevLast ? `${fmtShort(e.prevLast[0])} (${fmtDate(e.prevLast[1])})` : "-"} <b className={(changePct(e) ?? 0) >= 0 ? "up" : "down"}>{sign(changePct(e))}</b>
                {" · "}이전 최고 {e.prevMax ? fmtShort(e.prevMax[0]) : "-"} <b className={(vsPeakPct(e) ?? -1) >= 0 ? "up" : "down"}>{sign(vsPeakPct(e))}</b>
                {e.jeonse !== null && ` · 전세 ${fmtShort(e.jeonse)} (${Math.round((e.jeonse / e.amount) * 100)}%)`}
              </div>
              {props.picked === k && (
                <button className="ghost small" onClick={(ev) => { ev.stopPropagation(); props.onOpen(e); }}>이 지역 지도로 보기</button>
              )}
            </div>
          </li>
        ))}
        {!props.list.length && <li className="empty">조건에 맞는 거래가 없습니다</li>}
        <li className="fine">
          공개일 기준: 매일 배치가 국토부 자료에서 처음 본 거래 · 같은 단지·같은 평형(±1㎡) 이전 거래와 비교 · 기준 {props.asof ?? "-"}
        </li>
      </ol>
    </>
  );
}

/** 지도 위 카드: 투어나 선택 중인 거래 */
export function WeeklyCard({ e, rank, onClose }: { e: WeeklyEntry; rank: number; onClose: () => void }) {
  return (
    <div className="detail weekly-card">
      <div className="title">
        <b>{rank}. {e.name}</b>
        <button className="ghost" onClick={onClose}>닫기</button>
      </div>
      <p className="big-amt">{fmtLong(e.amount)}</p>
      <p className="sub">{e.sgg} {e.umd} · 전용 {(e.area100 / 100).toFixed(2)}㎡ · {e.floor ?? "-"}층 · 계약 {fmtDate(e.ymd)}</p>
      <table>
        <tbody>
          <tr><td>직전 거래</td><td>{e.prevLast ? `${fmtLong(e.prevLast[0])} · ${fmtDate(e.prevLast[1])}` : "-"}</td><td>{sign(changePct(e))}</td></tr>
          <tr><td>이전 최고</td><td>{e.prevMax ? `${fmtLong(e.prevMax[0])} · ${fmtDate(e.prevMax[1])}` : "-"}</td><td>{sign(vsPeakPct(e))}</td></tr>
          <tr><td>전세 중위</td><td>{fmtLong(e.jeonse)}</td><td>{e.jeonse !== null ? `${Math.round((e.jeonse / e.amount) * 100)}%` : "-"}</td></tr>
        </tbody>
      </table>
    </div>
  );
}
