#!/usr/bin/env bash
# Only touch disposable containers created by this invocation.
set -euo pipefail
cd "$(dirname "$0")/.."
containers=()
cleanup() {
 for cid in "${containers[@]}"; do docker stop -t 2 "$cid" >/dev/null 2>&1 || true; done
}
trap cleanup EXIT
export DB_TEST_PASS="$(node -p "require('node:crypto').randomBytes(18).toString('hex')")"
start(){
 local port=$1 variable=$2 cid binding
 shift 2
 cid=$(docker run --rm -d -p "127.0.0.1::$port" "$@")
 containers+=("$cid")
 binding=$(docker port "$cid" "$port/tcp")
 export "$variable=${binding##*:}"
}
start 3306 DB_MARIA -e MARIADB_DATABASE=sample -e MARIADB_USER=reader -e MARIADB_PASSWORD="$DB_TEST_PASS" -e MARIADB_RANDOM_ROOT_PASSWORD=1 mariadb:11.4
start 5432 DB_POSTGRES -e POSTGRES_DB=sample -e POSTGRES_USER=reader -e POSTGRES_PASSWORD="$DB_TEST_PASS" postgres:17-alpine
start 6379 DB_REDIS redis:7-alpine redis-server --requirepass "$DB_TEST_PASS"
node tests/live.mjs
if [ "${WEB:-0}" = 1 ]; then node tests/web.mjs; fi
