/** 재시도와 간격을 둔 fetch. 공공 API 는 간헐적으로 5xx 를 내므로 3번까지 다시 시도한다. */
export async function fetchRetry(url: string, init: RequestInit = {}, tries = 3): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
      if (res.status >= 500 || res.status === 429) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) {
      last = e;
      await sleep(1000 * 2 ** i);
    }
  }
  throw last;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 키 값이 로그에 남지 않게 URL 에서 serviceKey 를 가린다 */
export const redact = (url: string) => url.replace(/(serviceKey|key)=[^&]+/gi, "$1=***");
