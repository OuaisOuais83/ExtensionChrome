#!/usr/bin/env bash
# Runs the real-HTTP smoke test against a local `wrangler dev` process, starting one when none
# answers. Runs the full mode then the public mode. Exit status is the smoke test's: no fallback,
# a failing smoke fails the run.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
SERVER_DIR="$ROOT/apps/server"
BASE="http://localhost:8787"
PROBE="$BASE/.well-known/oauth-authorization-server"

if [ ! -f "$SERVER_DIR/.dev.vars" ]; then
  cp "$SERVER_DIR/.dev.vars.example" "$SERVER_DIR/.dev.vars"
fi
# A .dev.vars written by an older checkout may lack keys the example gained since: append each
# missing key with the example value (never overwrite a key that is present).
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    ''|'#'*) continue ;;
  esac
  key="${line%%=*}"
  if ! grep -q "^${key}=" "$SERVER_DIR/.dev.vars"; then
    if [ -n "$(tail -c1 "$SERVER_DIR/.dev.vars")" ]; then
      printf '\n' >>"$SERVER_DIR/.dev.vars"
    fi
    printf '%s\n' "$line" >>"$SERVER_DIR/.dev.vars"
  fi
done <"$SERVER_DIR/.dev.vars.example"

# The sign-in step needs the auth tables: apply the local D1 migrations (idempotent) before
# wrangler dev starts or is reused. No fallback: a failing migration fails the run.
cd "$ROOT"
pnpm --filter @relay/server exec wrangler d1 migrations apply relay-db --local >/dev/null

# The production invitation configuration (plan 06-01): the flag must not be "true" while a legal
# value of wrangler.jsonc is empty or still a {placeholder}. No fallback: a failing check fails the run.
node "$SERVER_DIR/scripts/check-invitation-config.ts"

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
# Full run (sign-in through the dev mailbox, consent, token, both MCP eras, revocation), then the
# public run that the deployed host gets (no mailbox, no account). Either failing fails the script.
node apps/server/scripts/smoke.ts "$BASE"
node apps/server/scripts/smoke.ts --public "$BASE"
