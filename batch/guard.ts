/**
 * 배치가 API 장애를 만났을 때를 위한 안전장치.
 *
 * 2026-12-13 실행에서 국토부 API 연결이 4시간 넘게 전부 실패했는데, 배치는 끝까지 돌면서
 * 받은 게 없는 시군구를 빈 묶음으로 덮어썼다. 그래서
 *  1) 연속 실패가 일정 수를 넘으면 일찍 멈추고
 *  2) 받지 못한 달이 있는 시군구는 기존 묶음이 있으면 그대로 둔다.
 */

/** 연속 실패를 세다가 limit 에 닿으면 true 를 돌려준다. 성공하면 0으로 돌아간다. */
export class FailureBreaker {
  private streak = 0;
  constructor(readonly limit: number) {}
  success(): void {
    this.streak = 0;
  }
  /** 실패를 하나 기록하고, 멈춰야 하면 true */
  failure(): boolean {
    this.streak++;
    return this.streak >= this.limit;
  }
  get count(): number {
    return this.streak;
  }
}

/**
 * 시군구 묶음을 새로 쓸지 정한다.
 * missingMonths: 받기에 실패했고 저장해 둔 원본도 없어서 비어 버린 달의 수
 * hasPrevious: 지난 실행이 이 시군구 묶음을 올려 두었는지 (regions.json 기준)
 */
export function shouldWriteBundle(missingMonths: number, hasPrevious: boolean): boolean {
  return missingMonths === 0 || !hasPrevious;
}

/**
 * regions.json 목록을 만든다.
 * fresh: 이번에 새로 쓴 시군구, kept: 기존 묶음을 그대로 둔 시군구의 lawd.
 * keepOthers 가 true 면 (일부 시군구만 돌린 경우) 이번에 다루지 않은 기존 항목도 남긴다.
 */
export function mergeRegions<T extends { lawd: string }>(
  prev: T[],
  fresh: T[],
  kept: ReadonlySet<string>,
  keepOthers: boolean,
): T[] {
  const freshLawds = new Set(fresh.map((e) => e.lawd));
  const carried = prev.filter((p) => !freshLawds.has(p.lawd) && (keepOthers || kept.has(p.lawd)));
  return [...carried, ...fresh].sort((a, b) => a.lawd.localeCompare(b.lawd));
}

/**
 * 꺼져도 배치를 멈추지 않는 부가 수집(전월세)용 스위치.
 * 매매 쪽 FailureBreaker 와 따로 센다. 연달아 limit 번 실패하면 (활용신청이 안 됐거나 API 장애)
 * 이번 실행 동안은 API 를 더 부르지 않고 저장해 둔 원본만 쓴다. 매매 수집과 종료 판정에는 영향이 없다.
 */
export class OptionalSource {
  private readonly breaker: FailureBreaker;
  private off = false;
  failures = 0;
  successes = 0;
  constructor(limit: number) {
    this.breaker = new FailureBreaker(limit);
  }
  get on(): boolean {
    return !this.off;
  }
  success(): void {
    this.successes++;
    this.breaker.success();
  }
  /** 실패를 하나 기록하고, 이번에 꺼졌으면 true */
  failure(): boolean {
    this.failures++;
    if (this.off) return false;
    if (this.breaker.failure()) {
      this.off = true;
      return true;
    }
    return false;
  }
  /** meta.json sources 에 적을 상태 */
  status(): string {
    if (this.successes === 0 && this.failures > 0) return `failed (${this.failures} 실패, 활용신청·연결 확인 필요)`;
    if (this.failures > 0) return `partial (${this.failures} 실패${this.off ? ", 중간에 멈춤" : ""})`;
    return "ok";
  }
}
