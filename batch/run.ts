/**
 * 매일 배치: 실거래·청약홈 수집 → 좌표 변환 → 시군구 묶음 JSON → R2 업로드
 *
 *   npm run batch                 # R2 에 업로드 (CLOUDFLARE_* 필요)
 *   npm run batch -- --local out  # out/ 폴더에 쓰기 (확인용)
 *   npm run batch -- --only 11290 # 일부 시군구만
 *
 * 원본 거래는 raw/{lawd}/{YYYYMM}.json 으로 저장해 두고, 매일은 최근 REFRESH_MONTHS 개월만 다시 받는다.
 */
import { monthsBefore } from "../src/lib/calc";
import type { Bundle, Meta, Region, WeeklyEntry, WeeklyFile } from "../src/lib/types";
import { fetchOfferings, type RawOffering } from "./applyhome";
import { buildBundle, regionEntry } from "./build";
import { cached, pickGeocoder } from "./geocode";
import { FailureBreaker, mergeRegions, shouldWriteBundle } from "./guard";
import { fetchAptRents, fetchAptTrades, type RawRent, type RawTrade } from "./molit";
import { LocalStore, R2, type Store } from "./r2";
import { APPLYHOME_AREAS, TARGET_REGIONS } from "./regions";
import { fetchWeeklyIndex } from "./rone";
import { mergeWeekly, newlySeen, weeklyEntries } from "./weekly";

const WINDOW_MONTHS = 36;
const REFRESH_MONTHS = Number(process.env.REFRESH_MONTHS ?? 3);
const MONTH_CONCURRENCY = 6;
/** 전월세는 최근 12개월만 (거래량이 매매의 2배 가까이라 묶음 크기와 호출 수를 줄인다) */
const RENT_MONTHS = 12;
/** 전월세 API 가 이만큼 연달아 실패하면 (미승인 등) 이번 실행에서는 더 부르지 않고 저장된 원본만 쓴다 */
const MAX_RENT_FAILURES = 12;
/**
 * 국토부 API 가 이만큼 연달아 실패하면 API 장애로 보고 멈춘다.
 * 한 시군구의 달 수(36)보다 크게 잡아, 시군구 하나만 이상할 때는 멈추지 않게 한다.
 */
const MAX_CONSECUTIVE_FAILURES = 40;

/** 최대 n개씩 동시에 실행하고 입력 순서대로 결과를 돌려준다 */
async function pool<T, R>(items: T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function kstToday(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
}

function monthList(asofInt: number, n: number): string[] {
  const out: string[] = [];
  for (let k = n - 1; k >= 0; k--) out.push(String(Math.floor(monthsBefore(asofInt, k) / 100)));
  return out;
}

async function main() {
  const env = process.env;
  const key = env.DATA_GO_KR_SERVICE_KEY;
  if (!key) throw new Error("DATA_GO_KR_SERVICE_KEY 가 없습니다");

  const local = arg("local");
  const store: Store = local
    ? new LocalStore(local)
    : new R2(env.CLOUDFLARE_ACCOUNT_ID!, env.CLOUDFLARE_API_TOKEN!, env.R2_BUCKET ?? "realestate-data");

  const only = arg("only")?.split(",");
  const regions = only ? TARGET_REGIONS.filter((r) => only.includes(r.lawd)) : TARGET_REGIONS;

  const asof = kstToday();
  const asofInt = Number(asof.replaceAll("-", ""));
  const generatedAt = new Date().toISOString();
  const months = monthList(asofInt, WINDOW_MONTHS);
  const refresh = new Set(months.slice(-REFRESH_MONTHS));
  const windowFrom = String(monthsBefore(asofInt, WINDOW_MONTHS)).replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3");

  const geoCache = (await store.getJson<Record<string, [number, number, string] | null>>("cache/geocode.json")) ?? {};
  const geocoder = pickGeocoder(env);
  const geocode = geocoder ? cached(geocoder, geoCache) : null;
  if (!geocode) console.warn("좌표 변환 키가 없어 좌표 없이 만듭니다 (반경 기능 비활성)");

  console.log(`청약홈 공고 수집 (${windowFrom} 이후)`);
  let offerings: RawOffering[] = [];
  let offeringsOk = true;
  try {
    offerings = await fetchOfferings(key, APPLYHOME_AREAS, windowFrom);
  } catch (e) {
    offeringsOk = false;
    console.error(`청약홈 실패: ${(e as Error).message}`);
  }

  // 지난 실행의 목록: 이번에 받지 못한 시군구의 기존 묶음을 지킬 때 쓴다
  const prevRegions = (await store.getJson<Region[]>("regions.json")) ?? [];
  const hadBundle = new Set(prevRegions.map((r) => r.lawd));

  const rentMonths = months.slice(-RENT_MONTHS);
  const rentBreaker = new FailureBreaker(MAX_RENT_FAILURES);
  let rentDisabled = !!env.SKIP_RENTS;
  const rentFailures: string[] = [];
  let rentCount = 0;

  const weeklyAdd: WeeklyEntry[] = [];
  const weeklyDone = new Set<string>();

  const failures: string[] = [];
  const breaker = new FailureBreaker(MAX_CONSECUTIVE_FAILURES);
  const kept = new Set<string>();
  const entries: Region[] = [];
  let geoSaved = Object.keys(geoCache).length;
  let tradeCount = 0, complexCount = 0, offeringCount = 0, bundles = 0;

  for (const region of regions) {
    // 달별 수집을 동시에 몇 개씩 (순서대로 돌리면 시군구 83 × 36개월이 몇 시간 걸림)
    let missingMonths = 0;
    const fresh: RawTrade[] = [];
    let compared = 0;
    const perMonth = await pool(months, MONTH_CONCURRENCY, async (ym) => {
      const rawKey = `raw/${region.lawd}/${ym}.json`;
      let rows = refresh.has(ym) ? null : await store.getJson<RawTrade[]>(rawKey);
      if (!rows) {
        try {
          const old = refresh.has(ym) ? await store.getJson<RawTrade[]>(rawKey) : null;
          rows = await fetchAptTrades(key, region.lawd, ym);
          breaker.success();
          if (old) {
            fresh.push(...newlySeen(old, rows));
            compared++;
          }
          await store.putJson(rawKey, rows);
        } catch (e) {
          failures.push(`${region.lawd} ${ym}: ${(e as Error).message}`);
          if (breaker.failure()) {
            throw new Error(
              `국토부 API 가 ${breaker.count}번 연달아 실패해 멈춥니다 (마지막: ${(e as Error).message}). ` +
                `meta.json 과 regions.json 은 바꾸지 않았습니다.`,
            );
          }
          rows = await store.getJson<RawTrade[]>(rawKey);
          if (!rows) {
            missingMonths++;
            rows = [];
          }
        }
      }
      return rows;
    });
    if (!shouldWriteBundle(missingMonths, hadBundle.has(region.lawd))) {
      kept.add(region.lawd);
      console.warn(`${region.lawd} ${region.sgg}: ${missingMonths}개월을 받지 못해 기존 묶음을 그대로 둡니다`);
      continue;
    }
    const raw: RawTrade[] = perMonth.flat();

    // 전월세: 실패해도 매매 묶음은 그대로 만든다
    const rentPerMonth = await pool(rentMonths, MONTH_CONCURRENCY, async (ym) => {
      const rawKey = `raw-rent/${region.lawd}/${ym}.json`;
      let rows = refresh.has(ym) || rentDisabled ? null : await store.getJson<RawRent[]>(rawKey);
      if (!rows && !rentDisabled) {
        try {
          rows = await fetchAptRents(key, region.lawd, ym);
          rentBreaker.success();
          await store.putJson(rawKey, rows);
        } catch (e) {
          rentFailures.push(`${region.lawd} ${ym}: ${(e as Error).message}`);
          if (rentBreaker.failure() && !rentDisabled) {
            rentDisabled = true;
            console.error(`전월세 API 가 ${rentBreaker.count}번 연달아 실패해 이번 실행에서는 저장된 원본만 씁니다 (마지막: ${(e as Error).message})`);
          }
        }
      }
      return rows ?? (await store.getJson<RawRent[]>(rawKey)) ?? [];
    });
    const rawRents: RawRent[] = rentPerMonth.flat();

    const bundle: Bundle = await buildBundle(region, raw, offerings, geocode, asof, generatedAt, rawRents);
    // 지난 원본과 비교한 달이 하나라도 있으면 이 시군구의 '새로 공개된 거래'를 갱신한다
    if (compared) {
      weeklyAdd.push(...weeklyEntries(fresh, raw, rawRents, bundle, asof, asofInt));
      weeklyDone.add(region.lawd);
    }
    await store.putJson(`b/${region.lawd}.json`, bundle);
    entries.push(regionEntry(region, bundle));
    bundles++;
    tradeCount += bundle.trades.length;
    complexCount += bundle.complexes.length;
    offeringCount += bundle.offerings.length;
    rentCount += bundle.rents?.length ?? 0;
    // 중간에 끊겨도 좌표 변환 결과가 남도록 시군구마다 저장
    if (geocode && Object.keys(geoCache).length !== geoSaved) {
      await store.putJson("cache/geocode.json", geoCache);

  const prevWeekly = (await store.getJson<WeeklyFile>("weekly.json"))?.entries ?? [];
  const weekly: WeeklyFile = { v: 1, asof, entries: mergeWeekly(prevWeekly, weeklyAdd, weeklyDone, asof) };
  await store.putJson("weekly.json", weekly);
  console.log(`주간: 새로 공개된 거래 ${weeklyAdd.length}건 (보관 ${weekly.entries.length}건)`);

  // 한국부동산원 주간 지수 (키가 있을 때만, 실패해도 배치는 계속)
  let indexState: string | null = null;
  if (env.REB_API_KEY) {
    try {
      const idx = await fetchWeeklyIndex(env.REB_API_KEY, asof);
      await store.putJson("index.json", idx);
      indexState = `ok (${idx.sale.length}개 지역)`;
      console.log(`부동산원 주간 지수: 매매 ${idx.sale.length}, 전세 ${idx.jeonse.length}개 지역`);
    } catch (e) {
      indexState = "failed";
      console.error(`부동산원 주간 지수 실패: ${(e as Error).message}`);
    }
  }
      geoSaved = Object.keys(geoCache).length;
    }
    console.log(`${region.lawd} ${region.sgg}: 단지 ${bundle.complexes.length}, 거래 ${bundle.trades.length}, 전월세 ${bundle.rents?.length ?? 0}, 분양 ${bundle.offerings.length}`);
  }

  await store.putJson("cache/geocode.json", geoCache);

  const prevWeekly = (await store.getJson<WeeklyFile>("weekly.json"))?.entries ?? [];
  const weekly: WeeklyFile = { v: 1, asof, entries: mergeWeekly(prevWeekly, weeklyAdd, weeklyDone, asof) };
  await store.putJson("weekly.json", weekly);
  console.log(`주간: 새로 공개된 거래 ${weeklyAdd.length}건 (보관 ${weekly.entries.length}건)`);

  // 한국부동산원 주간 지수 (키가 있을 때만, 실패해도 배치는 계속)
  let indexState: string | null = null;
  if (env.REB_API_KEY) {
    try {
      const idx = await fetchWeeklyIndex(env.REB_API_KEY, asof);
      await store.putJson("index.json", idx);
      indexState = `ok (${idx.sale.length}개 지역)`;
      console.log(`부동산원 주간 지수: 매매 ${idx.sale.length}, 전세 ${idx.jeonse.length}개 지역`);
    } catch (e) {
      indexState = "failed";
      console.error(`부동산원 주간 지수 실패: ${(e as Error).message}`);
    }
  }

  const version = `${asof.replaceAll("-", "")}-${generatedAt.slice(11, 19).replaceAll(":", "")}`;
  const meta: Meta = {
    v: 1, version, asof, generatedAt, windowFrom,
    provisionalMonths: months.slice(-2),
    bands: { "59": [58, 60], "84": [83, 85] },
    pyeongM2: 3.3058,
    counts: { bundles, trades: tradeCount, complexes: complexCount, offerings: offeringCount, rents: rentCount },
    sources: {
      trades: failures.length ? `partial (${failures.length} 실패${kept.size ? `, ${kept.size}곳 기존 유지` : ""})` : "ok",
      offerings: offeringsOk ? "ok" : "failed",
      rents: rentDisabled && !rentCount ? "failed" : rentFailures.length ? `partial (${rentFailures.length} 실패)` : "ok",
      geocoder: geocoder ? (env.GEOCODER ?? "auto") : null,
      index: indexState,
    },
    dev: env.DEV_DATA === "1",
  };
  // regions.json 은 기존 목록과 합쳐, 일부 시군구만 돌리거나 기존 묶음을 지킨 시군구가 사라지지 않게 한다
  const merged = mergeRegions(prevRegions, entries, kept, Boolean(only));
  await store.putJson("regions.json", merged);
  await store.putJson("meta.json", meta); // 마지막에 올려야 화면이 새 버전을 본다

  if (rentFailures.length) console.error(`전월세 실패 ${rentFailures.length}건:\n${rentFailures.slice(0, 5).join("\n")}`);
  if (failures.length) {
    console.error(`실패 ${failures.length}건:\n${failures.slice(0, 20).join("\n")}`);
    if (failures.length > regions.length * months.length * 0.2) process.exit(1);
  }
  console.log(`완료 ${version}: 시군구 ${bundles}, 단지 ${complexCount}, 거래 ${tradeCount}, 전월세 ${rentCount}, 분양 ${offeringCount}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
