import { OptionalSource } from "./guard";
import type { RawRent } from "./molit";
import type { Store } from "./r2";

/** 최대 n개씩 동시에 실행하고 입력 순서대로 결과를 돌려준다 */
export async function pool<T, R>(items: T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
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

export interface RentJob {
  store: Pick<Store, "getJson" | "putJson">;
  lawd: string;
  /** 모을 달 (YYYYMM) */
  months: string[];
  /** 저장해 둔 원본이 있어도 다시 받을 달 */
  refresh: ReadonlySet<string>;
  source: OptionalSource;
  fetch: (lawd: string, ym: string) => Promise<RawRent[]>;
  /** 실패 내용을 여기에 쌓는다 (로그용, 종료 판정에는 쓰지 않음) */
  failures: string[];
  concurrency: number;
}

/**
 * 한 시군구의 전월세 원본을 모은다. 받은 달은 raw-rent/{lawd}/{ym}.json 으로 저장하고,
 * 받지 못한 달은 저장해 둔 원본을 쓴다. 어느 달도 자료가 없으면 null (묶음에 rents 를 넣지 않음).
 * 어떤 오류도 밖으로 던지지 않는다: 전월세 때문에 매매 묶음이 멈추면 안 된다.
 */
export async function collectRents(job: RentJob): Promise<RawRent[] | null> {
  const { store, lawd, source, failures } = job;
  try {
    const perMonth = await pool(job.months, job.concurrency, async (ym) => {
      const rawKey = `raw-rent/${lawd}/${ym}.json`;
      if (!job.refresh.has(ym)) {
        const saved = await store.getJson<RawRent[]>(rawKey);
        if (saved) return saved;
      }
      if (source.on) {
        try {
          const rows = await job.fetch(lawd, ym);
          source.success();
          await store.putJson(rawKey, rows);
          return rows;
        } catch (e) {
          failures.push(`${lawd} ${ym}: ${(e as Error).message}`);
          if (source.failure()) console.warn(`전월세 API 가 연달아 실패해 이번 실행에서는 저장된 전월세만 씁니다`);
        }
      }
      return store.getJson<RawRent[]>(rawKey);
    });
    return perMonth.some((rows) => rows !== null) ? perMonth.flatMap((rows) => rows ?? []) : null;
  } catch (e) {
    failures.push(`${lawd}: ${(e as Error).message}`);
    return null;
  }
}
