#!/usr/bin/env bash
# Run from the checked out SDK, against a fresh disposable Redis service only.
set -euo pipefail
ci=$(cd "$(dirname "$0")" && pwd)
sdk=$PWD
issue=${1:?Pass the issue number}
tmp=$(mktemp -d)
export REDIS_URL=redis://127.0.0.1:6379/4 IOREDIS_TEST_URL=redis://127.0.0.1:6379/4
export NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost
node "$ci/redis-rest.cjs" &
bridge=$!
trap 'kill "$bridge" 2>/dev/null || true; rm -rf "$tmp"' EXIT
db=0
for region in '' US1_ APN_ EU2_; do
  url=http://127.0.0.1:18486/$db
  export "${region}UPSTASH_REDIS_REST_URL=$url" "${region}UPSTASH_REDIS_REST_TOKEN=local"
  curl --retry 6 --retry-connrefused --retry-delay 1 -fsS "$url" -d '["PING"]' | grep -q PONG
  kill -0 "$bridge"
  ((db+=1))
done

run_tests() {
  echo "bun test $*"
  NO_COLOR=1 bun test "$@" 2>&1 | tee "$tmp/results.log"
  grep -Eq '^[[:space:]]*[1-9][0-9]* pass' "$tmp/results.log"
  if grep -Eq '^[[:space:]]*[1-9][0-9]* skip' "$tmp/results.log"; then
    echo "Skipped tests are not allowed" >&2
    exit 1
  fi
}

echo "Focused tests on unmodified SDK head for #$issue"
case "$issue" in
  115) run_tests examples/ioredis-adapter.test.js ;;
  126) run_tests examples/combine-fixed-windows.test.ts ;;
  133) run_tests src/analytics-retention.test.ts src/analytics.test.ts ;;
  178) run_tests src/cachedFixedWindow.test.ts ;;
  192) run_tests src/slidingWindowResponse.test.ts src/reply.test.ts ;;
  *) exit 2 ;;
esac

# Run all source tests on a disposable copy. The older cache branch embeds
# an Upstash-only Lua flag in its scripts, so exercise its exact changed
# files against the pinned portable Redis implementation from upstream.
if [[ "$issue" == 178 ]]; then
  echo "Full suite for #178 overlays the four changed files on upstream 6cdaafe"
  sdk=$sdk/../baseline
  cp -R ../baseline/src "$tmp/"
  cp src/{cache.ts,cachedFixedWindow.test.ts,single.ts,types.ts} "$tmp/src/"
else
  cp -R src "$tmp/"
fi
cp "$sdk"/{package.json,tsconfig.json} "$tmp/"
ln -s "$sdk/node_modules" "$tmp/node_modules"
cd "$tmp"
echo 'Local adaptations: EVAL spy and timeout stub, plain Lua SCRIPT LOAD plus exact flagged SHA1, midpoint load start.'
echo 'Live Upstash key locking and geographic replication: NOT TESTED'
python3 "$ci/local-tests.py"
run_tests src
