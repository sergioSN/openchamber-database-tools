#!/usr/bin/env bash
# Only touch disposable containers created by this invocation.
set -euo pipefail
cd "$(dirname "$0")/.."
containers=()
tls=$(mktemp -d)
export TEST_CA="$tls/cert.pem"
cleanup() {
 for cid in "${containers[@]}"; do docker stop -t 2 "$cid" >/dev/null 2>&1 || true; done
 rm -f "$tls/key.pem" "$TEST_CA"
 rmdir "$tls"
}
trap cleanup EXIT
# Trust only a one-use certificate in the test client and service processes.
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost \
 -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,DNS:sample.abcdefghijkl.eu-west-1.rds.amazonaws.com,DNS:sample.proxy-abcdefghijkl.eu-west-1.rds.amazonaws.com" \
 -keyout "$tls/key.pem" -out "$TEST_CA" 2>/dev/null
export DB_TEST_PASS="$(node -p "require('node:crypto').randomBytes(18).toString('hex')")"
start(){
 local port=$1 variable=$2 cid binding
 shift 2
 cid=$(docker create --rm -p "127.0.0.1::$port" "$@")
 containers+=("$cid")
 if [ "$variable" = DB_MYSQL ]; then
   # Only copy to this disposable container. The host directory is private.
   chmod 644 "$tls/key.pem" "$TEST_CA"
   docker cp "$TEST_CA" "$cid:/tmp/test-cert.pem"
   docker cp "$tls/key.pem" "$cid:/tmp/test-key.pem"
 fi
 docker start "$cid" >/dev/null
 binding=$(docker port "$cid" "$port/tcp")
 export "$variable=${binding##*:}"
}
start 3306 DB_MARIA -e MARIADB_DATABASE=sample -e MARIADB_USER=reader -e MARIADB_PASSWORD="$DB_TEST_PASS" -e MARIADB_RANDOM_ROOT_PASSWORD=1 mariadb:11.4 --skip-ssl
start 3306 DB_MYSQL -e MYSQL_DATABASE=sample -e MYSQL_USER=reader -e MYSQL_PASSWORD="$DB_TEST_PASS" -e MYSQL_RANDOM_ROOT_PASSWORD=yes mysql:8.4 --ssl-cert=/tmp/test-cert.pem --ssl-key=/tmp/test-key.pem --require-secure-transport=ON
start 5432 DB_POSTGRES -e POSTGRES_DB=sample -e POSTGRES_USER=reader -e POSTGRES_PASSWORD="$DB_TEST_PASS" postgres:17-alpine
start 6379 DB_REDIS redis:7-alpine redis-server --requirepass "$DB_TEST_PASS"
NODE_EXTRA_CA_CERTS="$TEST_CA" node tests/live.mjs
if [ "${WEB:-0}" = 1 ]; then node tests/web.mjs; fi
