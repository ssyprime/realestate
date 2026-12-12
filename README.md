# realestate

수도권 아파트 실거래·리딩단지·신규 분양 대시보드 (Cloudflare Workers + R2, 매일 GitHub Actions 배치).

## 처음 설정
1. `cp .env.example .env.local` 후 값 채우기 (설명은 `.env.example` 안에 있음)
2. `./scripts/push-secrets.sh` 로 GitHub Secrets / Worker Secrets 등록
