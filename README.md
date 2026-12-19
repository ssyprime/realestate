# realestate

수도권 아파트 실거래·리딩단지·신규 분양 대시보드.
Cloudflare Worker(화면 + API) + R2(데이터) + GitHub Actions(매일 수집).

```
batch/      매일 수집: 국토부 실거래가 → 청약홈 → 좌표 변환 → 시군구별 JSON → R2
src/lib/    화면과 배치가 같이 쓰는 계산(집계·순위·반경)과 데이터 형식
web/        화면 (Vite + React, 네이버 지도)
imjang/     재개발 임장 화면 /imjang/ : 서울 정비구역 지도, 구역별 임장 기록·매물·분담금 계산, 빌라·단독 실거래. 계산은 src/lib/imjang/, API 는 worker/src/imjang.ts
lodge/      숙박 투자 분석 화면 /lodgelab/ : 수익 계산기(/), 호스텔 판정기(/check). 계산은 src/lib/lodge/, API 는 worker/src/lodge.ts
worker/     Cloudflare Worker: 로그인, /estatemap/data/* (R2), /estatemap/api/geocode, 정적 파일
site/       루트(/) 화면 자리. 앱은 https://realestate.ssyworks.com/estatemap/ , 숙박 계산기는 /lodgelab/
```

## 처음 설정
1. `cp .env.example .env.local` 후 값 채우기 (각 칸 설명은 `.env.example` 안에 있음)
2. `./scripts/push-secrets.sh` → GitHub Secrets 와 Worker Secrets 등록
3. GitHub Actions → **daily-batch** → Run workflow, `refresh_months` 에 `36` (처음 한 번 전체 수집)
4. `main` 에 머지하면 **deploy** 가 자동 배포

## 로컬에서
```bash
npm ci
npm test
npm run batch -- --local out --only 11290   # out/ 에 JSON 생성 (DATA_GO_KR_SERVICE_KEY 필요)
npm run build && npx wrangler dev -c worker/wrangler.jsonc   # worker/.dev.vars 에 SITE_PASSWORD, SESSION_SECRET
```

## 숙박 판정기 API
- `GET /lodgelab/api/parcel?q=주소` (로그인 필요): VWorld 검색·연속지적도·토지이용계획·토지특성 + 건축HUB 건축물대장 표제부를 모아 반환, R2 `lodge/parcel/{PNU}.json` 에 30일 캐시.
- Worker 비밀 값 `DATA_GO_KR_SERVICE_KEY` 필요 (`./scripts/push-secrets.sh worker`). data.go.kr 에서 '건축HUB 건축물대장정보 서비스' 활용 신청, VWorld 에서 토지이용계획·토지특성 API 사용 설정이 되어 있어야 합니다.

## 재개발 임장 API (/imjang/api/*, 로그인 필요)
- `GET districts`: 서울 정비구역 3천여 곳. 서울도시공간포털 UPIS 레이어(`IMJANG_ARCGIS_URL`)를 자치구별로 받아 R2 `imjang/districts.json` 에 7일 캐시. 원본이 막히면 이전 파일을 주고 6시간 뒤 다시 시도. `?refresh=1` 은 바로 다시 받기.
  - Worker 에서 원본이 계속 막히면 한국 IP 컴퓨터에서 `npx tsx batch/imjang-districts.ts out/districts.json` 후 `npx wrangler r2 object put realestate-data/imjang/districts.json --file out/districts.json --content-type application/json --remote`.
  - 원본 주소에 DEV 가 들어 있어 바뀔 수 있음. 바뀌면 포털의 `/content/new/bsns/bsnsMapInit.js` 에서 새 주소 확인.
- `GET trades?lawd=11590&ym=202611&type=apt|rh|sh|offi&mode=sale|rent`: 국토부 실거래 (Worker 비밀 값 `DATA_GO_KR_SERVICE_KEY`). R2 `imjang/trades/` 에 캐시 (최근 두 달은 12시간).
- `GET notes`, `GET/PUT notes/{구역id}`: 임장 기록. R2 `imjang/notes/{id}.json` + `imjang/notes-index.json`.

## 데이터 형식
- `meta.json`: 버전·기준일·수집 상태. 화면은 이것만 매번 새로 받고 나머지는 `?v=버전` 으로 캐시.
- `regions.json`: 시군구 목록, 읍면동, 중심 좌표, 반지름(km).
- `b/{시군구코드}.json`: 단지 목록, 거래 `[단지번호, 계약일, 전용면적×100, 층, 거래가(만원)]`, 분양 공고, 동 중심 좌표.
- `raw/{시군구}/{YYYYMM}.json`, `cache/geocode.json`: 배치 내부용 (화면에서 접근 불가).

## 알려진 한계 (1차)
- 공급면적 평당가(건축물대장), 분양권 거래, KB 지수는 아직 없음.
- 2026년 개편된 인천·화성 구는 개편 전 달의 거래가 새 코드로 조회되지 않을 수 있음 (첫 수집 결과로 확인 필요).
