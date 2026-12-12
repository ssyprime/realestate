import { fetchRetry } from "./http";

/** Cloudflare REST API 로 R2 객체를 읽고 쓴다 (API 토큰만 있으면 됨, S3 키 불필요). */
export class R2 {
  constructor(private accountId: string, private token: string, private bucket: string) {}

  private url(key: string) {
    return `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/r2/buckets/${this.bucket}/objects/${key
      .split("/").map(encodeURIComponent).join("/")}`;
  }

  async getJson<T>(key: string): Promise<T | null> {
    const res = await fetchRetry(this.url(key), { headers: { authorization: `Bearer ${this.token}` } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`R2 GET ${key}: HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  async putJson(key: string, value: unknown, cacheControl = "no-cache"): Promise<void> {
    const res = await fetchRetry(this.url(key), {
      method: "PUT",
      headers: {
        authorization: `Bearer ${this.token}`,
        "content-type": "application/json; charset=utf-8",
        "cache-control": cacheControl,
      },
      body: JSON.stringify(value),
    });
    if (!res.ok) throw new Error(`R2 PUT ${key}: HTTP ${res.status} ${await res.text()}`);
  }
}

/** 로컬 실행용: R2 대신 폴더에 쓴다 */
export class LocalStore {
  constructor(private dir: string) {}
  async getJson<T>(key: string): Promise<T | null> {
    const fs = await import("node:fs/promises");
    try {
      return JSON.parse(await fs.readFile(`${this.dir}/${key}`, "utf8")) as T;
    } catch {
      return null;
    }
  }
  async putJson(key: string, value: unknown): Promise<void> {
    const fs = await import("node:fs/promises");
    const path = `${this.dir}/${key}`;
    await fs.mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
    await fs.writeFile(path, JSON.stringify(value));
  }
}

export type Store = Pick<R2, "getJson" | "putJson">;
