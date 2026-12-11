#!/usr/bin/env sh
# Chạy toàn bộ unit test + integration test trên DB tạm, không động tới dữ liệu thật.
set -e
cd "$(dirname "$0")/.."
trap 'docker compose -p owls-qa -f docker-compose.test.yml down -v --remove-orphans >/dev/null 2>&1' EXIT
docker compose -p owls-qa -f docker-compose.test.yml run --rm --build qa
docker compose -p owls-qa -f docker-compose.test.yml --profile ui run --rm --build ui
