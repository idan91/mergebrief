#!/bin/sh
# One image, four words: `api`, `web`, `worker` start a service, `migrate`
# applies pending migrations and exits. Extra arguments pass through.
set -eu

# Plain JS from docker/bundle-services.mjs, whose stack traces name the
# TypeScript file and line. MERGEBRIEF_RUN_SOURCE=true compiles that TypeScript
# at each start instead: slower, and the way back if a bundle misbehaves.
case "${MERGEBRIEF_RUN_SOURCE:-false}" in
  false) code=dist ext=js flag=--enable-source-maps ;;
  true) code=src ext=ts flag=--import=tsx ;;
  *)
    echo "docker-entrypoint.sh: MERGEBRIEF_RUN_SOURCE must be true or false" >&2
    exit 1
    ;;
esac

word="${1:-}"
if [ $# -gt 0 ]; then
  shift
fi

case "$word" in
  api)
    cd /app/apps/api
    exec node "$flag" --import "./$code/instrument.$ext" "$code/main.$ext" "$@"
    ;;
  worker)
    cd /app/apps/worker
    exec node "$flag" --import "./$code/instrument.$ext" "$code/main.$ext" "$@"
    ;;
  migrate)
    cd /app/apps/api
    exec node "$flag" "$code/migrate.$ext" "$@"
    ;;
  web)
    cd /app/apps/web
    exec node "$flag" --import "./$code/instrument.$ext" "$code/serve.$ext" "$@"
    ;;
  *)
    echo "usage: docker-entrypoint.sh api | web | worker | migrate" >&2
    exit 1
    ;;
esac
