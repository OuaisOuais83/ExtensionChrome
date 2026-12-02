#!/usr/bin/env bash
# Local preview of the public site (plan 07-09, decision B13): starts a second `wrangler dev` on
# port 8788 that treats localhost:8788 as the site host (the apex), then runs scripts/check-site.ts
# against it over real HTTP. No production host is contacted and nothing is deployed.
#
# Two expectations, both required for exit 0:
# - the plain check passes (landing, legal, isolation, robots, assets, theme, then SITE OK);
# - the publish check (--publish) refuses the legal page while it still shows the placeholder
#   (the publisher values of wrangler.jsonc are empty until the owner fills them), and passes
#   once they are filled. Either outcome is correct for its own state; any other outcome fails.
#
# The Worker must see the request host localhost:8788 (wrangler.jsonc dev.host is localhost:8787):
# that is the --local-upstream flag of wrangler 4.168, with --upstream-protocol http.
# The preview never touches the application host dev server on 8787, and it stops only what it started.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
SERVER_DIR="$ROOT/apps/server"
BASE="http://localhost:8788"
INSPECTOR_PORT=9339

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

answers() {
  curl -fsS --max-time 2 -o /dev/null "$BASE/robots.txt" 2>/dev/null
}

# Something else already answers on the preview port: it is not ours to stop, and a check against it
# would prove nothing about this checkout.
if curl -sS --max-time 2 -o /dev/null "$BASE/" 2>/dev/null; then
  echo "site-local: port 8788 is already in use by another process; stop it first" >&2
  exit 1
fi

DEV_PID=""
DEV_LOG=""
PERSIST=""
cleanup() {
  if [ -n "$DEV_PID" ]; then
    # wrangler spawns workerd as a child: stop the whole process group.
    kill -- "-$DEV_PID" 2>/dev/null || kill "$DEV_PID" 2>/dev/null || true
    wait "$DEV_PID" 2>/dev/null || true
  fi
  if [ -n "$DEV_LOG" ]; then
    rm -f "$DEV_LOG"
  fi
  if [ -n "$PERSIST" ]; then
    rm -rf "$PERSIST"
  fi
}
trap cleanup EXIT

DEV_LOG="$(mktemp)"
PERSIST="$(mktemp -d)"
cd "$ROOT"
setsid pnpm --filter @relay/server exec wrangler dev \
  --port 8788 \
  --inspector-port "$INSPECTOR_PORT" \
  --persist-to "$PERSIST" \
  --local-upstream localhost:8788 \
  --upstream-protocol http \
  --var SITE_HOSTS:localhost:8788 \
  --var SITE_BASE_URL:http://localhost:8788 \
  >"$DEV_LOG" 2>&1 &
DEV_PID=$!

# Only the site router serves /robots.txt on this host, so a 200 proves the preview host is
# dispatched as the site and not as the application.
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
  tail -n 40 "$DEV_LOG" >&2
  echo "site-local: the preview host was not served as the site" >&2
  exit 1
fi

# 1. The plain check must pass.
node "$SERVER_DIR/scripts/check-site.ts" "$BASE"

# 2. The publish gate: it must refuse the placeholder, or pass filled values.
LEGAL_BODY="$(curl -fsS --max-time 10 -H 'Accept: text/html' "$BASE/mentions-legales")"
PUBLISH_OUT=""
PUBLISH_RC=0
PUBLISH_OUT="$(node "$SERVER_DIR/scripts/check-site.ts" "$BASE" --publish 2>&1)" || PUBLISH_RC=$?
printf '%s\n' "$PUBLISH_OUT" | sed 's/^/publish: /'

if printf '%s' "$LEGAL_BODY" | grep -q '\[À COMPLÉTER'; then
  if [ "$PUBLISH_RC" -eq 1 ] && printf '%s\n' "$PUBLISH_OUT" | grep -qx 'FAIL legal'; then
    echo "publish gate refuses placeholders"
  else
    echo "site-local: the publish gate did not refuse a legal page with placeholders" >&2
    exit 1
  fi
else
  if [ "$PUBLISH_RC" -eq 0 ] && printf '%s\n' "$PUBLISH_OUT" | grep -qx 'SITE OK'; then
    echo "publish gate passes filled values"
  else
    echo "site-local: the publish gate did not pass a legal page with filled values" >&2
    exit 1
  fi
fi
