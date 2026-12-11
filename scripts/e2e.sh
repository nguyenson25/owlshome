#!/usr/bin/env sh
# E2E bằng trình duyệt thật trên stack tạm (DB RAM). Dùng: ./scripts/e2e.sh [tham số playwright, vd: --project=mobile]
set -e
cd "$(dirname "$0")/.."
trap 'docker compose -p owls-e2e -f docker-compose.test.yml --profile e2e down -v --remove-orphans >/dev/null 2>&1' EXIT
E2E_ARGS="$*" docker compose -p owls-e2e -f docker-compose.test.yml --profile e2e up --build --abort-on-container-exit --exit-code-from e2e e2e 2>&1 | grep -vE "^(e2e-api|e2e-web|qa-db)-1 +\|"
