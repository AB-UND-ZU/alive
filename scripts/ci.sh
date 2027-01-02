#!/bin/sh
set -eu

ci_start=$(date +%s)
trap 'status=$?; end=$(date +%s); printf "[ci] total: %ss (exit %s)\n" "$((end - ci_start))" "$status"; exit "$status"' EXIT

phase() {
  label=$1
  shift
  start=$(date +%s)
  status=0
  "$@" || status=$?
  end=$(date +%s)
  printf '[ci] %s: %ss (exit %s)\n' "$label" "$((end - start))" "$status"
  return "$status"
}

# Repo commands are also runnable independently for development.
phase typecheck npm run typecheck
phase lint npm run lint
phase build-tools npm run build:test
phase wiki-tools npm run wiki:test:tools
phase server npm run test:server
if [ "${1:-}" = --quick ]; then exit 0; fi

phase coverage npm run test:ci
if [ "${1:-}" = --throttled ]; then
  phase site npm run build:site:ci -- --throttled
else
  phase site npm run build:site:ci
fi
unset PLAYWRIGHT_BASE_URL WIKI_TEST_DEV
export PLAYWRIGHT_SITE_DIR=${BUILD_PATH:-build}
export PLAYWRIGHT_SITE_PREFIX=${PUBLIC_URL:-/}
phase browser npm run wiki:test:browser
phase reload npm run wiki:test:reload
