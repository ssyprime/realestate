// 서울 정비구역을 이 컴퓨터에서 받아 JSON 파일로 저장한다.
// Worker 가 서울시 서버에 막힐 때 쓰는 우회로: 한국 IP 컴퓨터에서 실행 후 R2 에 올린다.
//   npx tsx batch/imjang-districts.ts out/districts.json
//   npx wrangler r2 object put realestate-data/imjang/districts.json --file out/districts.json --content-type application/json --remote
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { SEOUL_GU, toDistricts } from "../src/lib/imjang/districts";

const URL_BASE =
  process.env.IMJANG_ARCGIS_URL ??
  "https://urban.seoul.go.kr/proxy/proxy.jsp?http://98.33.2.225:6080/arcgis/rest/services/UPIS_20220704_WMS/DEV/MapServer/1/query";

async function main() {
  const out = process.argv[2] ?? "out/districts.json";
  const features: unknown[] = [];
  for (const [code, name] of SEOUL_GU) {
    const q = new URLSearchParams({ where: `SIGNGU_SE='${code}'`, outFields: "*", outSR: "4326", returnGeometry: "true", f: "json" });
    const res = await fetch(`${URL_BASE}?${q}`);
    const j = (await res.json()) as { features?: unknown[]; error?: { message?: string } };
    if (j.error) throw new Error(`${name}: ${j.error.message}`);
    features.push(...(j.features ?? []));
    console.log(`${name} ${j.features?.length ?? 0}`);
  }
  const districts = toDistricts(features as Parameters<typeof toDistricts>[0]);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ ok: true, fetchedAt: new Date().toISOString(), districts }));
  console.log(`${districts.length}곳 → ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
