#!/usr/bin/env bash
# Runs the real-HTTP smoke test against a local `wrangler dev` process, starting one when none
# answers. Exit status is the smoke test's: no fallback, a failing smoke fails the run.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
SERVER_DIR="$ROOT/apps/server"
BASE="http://localhost:8787"
PROBE="$BASE/.well-known/oauth-authorization-server"

if [ ! -f "$SERVER_DIR/.dev.vars" ]; then
  cp "$SERVER_DIR/.dev.vars.example" "$SERVER_DIR/.dev.vars"
fi

answers() {
  curl -fsS --max-time 2 -o /dev/null "$PROBE" 2>/dev/null
}

DEV_PID=""
DEV_LOG=""
cleanup() {
  if [ -n "$DEV_PID" ]; then
    # wrangler spawns workerd as a child: stop the whole process group.
    kill -- "-$DEV_PID" 2>/dev/null || kill "$DEV_PID" 2>/dev/null || true
    wait "$DEV_PID" 2>/dev/null || true
  fi
  if [ -n "$DEV_LOG" ]; then
    rm -f "$DEV_LOG"
  fi
}
trap cleanup EXIT

if ! answers; then
  DEV_LOG="$(mktemp)"
  cd "$ROOT"
  setsid pnpm --filter @relay/server run dev >"$DEV_LOG" 2>&1 &
  DEV_PID=$!
  ready=0
  for _ in $(seq 1 90); do
    if answers; then
      ready=1
      break
    fi
    if ! kill -0 "$DEV_PID" 2>/dev/null; then
      break
    fi
    sleep 1
  done
  if [ "$ready" -ne 1 ]; then
    echo "wrangler dev did not come up within 90 s; last output:" >&2
    tail -n 40 "$DEV_LOG" >&2
    exit 1
  fi
fi

cd "$ROOT"
node apps/server/scripts/smoke.ts "$BASE"
