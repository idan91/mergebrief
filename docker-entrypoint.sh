#!/bin/sh
# One image, four words: `api`, `web`, `worker` start a service, `migrate`
# applies pending migrations and exits. Extra arguments pass through. Each runs
# the plain JS docker/bundle-services.mjs built; the flag makes a stack trace
# name the TypeScript file and line.
set -eu

word="${1:-}"
if [ $# -gt 0 ]; then
  shift
fi

case "$word" in
  api)
    cd /app/apps/api
    exec node --enable-source-maps --import ./dist/instrument.js dist/main.js "$@"
    ;;
  worker)
    cd /app/apps/worker
    exec node --enable-source-maps --import ./dist/instrument.js dist/main.js "$@"
    ;;
  migrate)
    cd /app/apps/api
    exec node --enable-source-maps dist/migrate.js "$@"
    ;;
  web)
    cd /app/apps/web
    exec node --enable-source-maps --import ./dist/instrument.js dist/serve.js "$@"
    ;;
  *)
    echo "usage: docker-entrypoint.sh api | web | worker | migrate" >&2
    exit 1
    ;;
esac
