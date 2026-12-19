#!/usr/bin/env bash
# .env.local 의 값을 GitHub Secrets 와 Cloudflare Worker Secrets 에 등록합니다.
# 필요: gh (gh auth login 완료), npx wrangler (Cloudflare 로그인 또는 CLOUDFLARE_API_TOKEN)
# 사용: ./scripts/push-secrets.sh            (둘 다)
#       ./scripts/push-secrets.sh github     (GitHub 만)
#       ./scripts/push-secrets.sh worker     (Worker 만)
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE=".env.local"
[ -f "$ENV_FILE" ] || { echo "$ENV_FILE 가 없습니다. cp .env.example .env.local 후 값을 채우세요."; exit 1; }

REPO="ssyprime/realestate"
WORKER_NAME="realestate"
TARGET="${1:-all}"

# GitHub Actions(배치)에서 쓰는 값
GITHUB_KEYS=(DATA_GO_KR_SERVICE_KEY REB_API_KEY NEXT_PUBLIC_NAVER_MAP_CLIENT_ID NAVER_MAP_CLIENT_SECRET MOIS_POPULATION_API_URL MOIS_POPULATION_API_KEY SCHOOLINFO_API_KEY VWORLD_API_KEY VWORLD_DOMAIN CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_TOKEN R2_BUCKET)
# Cloudflare Worker(사이트)에서 쓰는 비밀 값
WORKER_KEYS=(NAVER_MAP_CLIENT_SECRET VWORLD_API_KEY DATA_GO_KR_SERVICE_KEY SITE_PASSWORD SESSION_SECRET)

get() { grep -E "^$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2- ; }

if [ "$TARGET" = all ] || [ "$TARGET" = github ]; then
  for k in "${GITHUB_KEYS[@]}"; do
    v="$(get "$k")"
    if [ -n "$v" ]; then printf '%s' "$v" | gh secret set "$k" --repo "$REPO" && echo "GitHub  ✓ $k"; else echo "GitHub  - $k (비어 있음, 건너뜀)"; fi
  done
fi

if [ "$TARGET" = all ] || [ "$TARGET" = worker ]; then
  for k in "${WORKER_KEYS[@]}"; do
    v="$(get "$k")"
    if [ -n "$v" ]; then printf '%s' "$v" | npx -y wrangler secret put "$k" --name "$WORKER_NAME" >/dev/null && echo "Worker  ✓ $k"; else echo "Worker  - $k (비어 있음, 건너뜀)"; fi
  done
fi
echo "완료. 값은 화면에 출력하지 않았습니다."
