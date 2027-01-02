# syntax=docker/dockerfile:1
# The one image a release ships: api, web and worker, each started by one
# word (see docker-entrypoint.sh). Build context is the REPO ROOT: every app
# depends on workspace packages. The services run plain JS built from their
# TypeScript: compiling it cost seconds of CPU per start. The source ships too,
# for MERGEBRIEF_RUN_SOURCE and for stack traces to point at.
#
# Three stages. `builder` installs everything and builds the web bundle and
# the services' bundles, all plain JS and CSS; `runtime-deps` installs the same
# three apps' closure with `--prod` and prunes tests and Vite; the final stage
# copies an allow-list from both, so dev tooling, test suites, tools/ and eval
# cases never ship. Both install stages run on the builder's own platform.
# `runtime-deps` runs once per target and installs only that target's native
# binaries (esbuild under tsx) through pnpm's supportedArchitectures, set
# inside the build only, with install scripts off: esbuild's postinstall
# checks the HOST's binary, and none of the scripts matter at runtime. An
# alpine (musl) base is part of that contract: a glibc NODE_IMAGE would boot
# without the bindings.
ARG NODE_IMAGE=node:26.15.1-alpine

FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS workspace

# corepack pins pnpm to the workspace's `packageManager` field. Node 25 stopped
# bundling it, so it installs at its own pin.
RUN npm install --global corepack@0.36.0 && corepack enable

WORKDIR /app
RUN chown node:node /app
USER node

# Source (filtered by .dockerignore). Deliberately NOT the lockfile-first
# `pnpm fetch` split: image builds are per release and a plain filtered
# install is the proven path (pnpm fetch stalls under some BuildKit setups).
COPY --chown=node:node . .

FROM workspace AS builder

RUN pnpm install --frozen-lockfile \
  --filter api... \
  --filter worker... \
  --filter web...

# The build produces dist/server/server.js, dist/client and its brotli and gzip
# encodings in dist/client-encoded; `src/serve.ts` serves them at runtime: the
# whole web tier, no CDN.
RUN pnpm --dir apps/web build

# The workspace's own code as plain JS, npm packages left external: each
# app's `dist/` links the ones it loads, in the `node_modules` below.
RUN node docker/bundle-services.mjs

FROM workspace AS runtime-deps
ARG TARGETARCH

RUN cpu="$TARGETARCH" \
  && if [ "$cpu" = amd64 ]; then cpu=x64; fi \
  && printf '\nsupportedArchitectures:\n  os: [linux]\n  cpu: [%s]\n  libc: [musl]\n' "$cpu" >> pnpm-workspace.yaml \
  && pnpm install --frozen-lockfile --prod --ignore-scripts \
  --filter api... \
  --filter worker... \
  --filter web...

# Vite arrives only as the TanStack build plugins' optional peer, which pnpm
# satisfies from web's own dev dependency. Nothing at runtime imports it: the
# web tier serves the built bundle.
RUN rm -rf node_modules/.pnpm/vite@* \
  && find node_modules/.pnpm -path '*/node_modules/vite' -type l -delete \
  && find node_modules/.pnpm -path '*/.bin/vite' -delete

# Test suites, their config and helpers, and the agent notes ride beside the
# source; nothing at runtime reads them.
RUN rm -rf apps/*/test apps/*/e2e packages/*/test \
  && rm apps/web/src/server/api/test-utils.ts \
  && find apps packages -type f \
    \( -name '*.test.ts' -o -name '*.test.tsx' -o -name '*.test.mts' -o -name '*.snap' \
    -o -name 'vitest.config.ts' -o -name AGENTS.md -o -name CLAUDE.md \) \
    -delete

# The bundles meet the production `node_modules` here: a link to a package
# missing from it stops the build instead of the service.
COPY --from=builder --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --from=builder --chown=node:node /app/apps/worker/dist ./apps/worker/dist
COPY --from=builder --chown=node:node /app/apps/web/dist ./apps/web/dist
RUN ! find apps/*/dist/node_modules -type l ! -exec test -e {} \; -print | grep .

FROM ${NODE_IMAGE}

WORKDIR /app
COPY --from=runtime-deps --chown=node:node /app/package.json /app/pnpm-workspace.yaml /app/tsconfig.base.json ./
COPY --from=runtime-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=runtime-deps --chown=node:node /app/packages ./packages
COPY --from=runtime-deps --chown=node:node /app/apps/api ./apps/api
COPY --from=runtime-deps --chown=node:node /app/apps/worker ./apps/worker
COPY --from=runtime-deps --chown=node:node /app/apps/web/package.json /app/apps/web/tsconfig.json ./apps/web/
COPY --from=runtime-deps --chown=node:node /app/apps/web/node_modules ./apps/web/node_modules
# The source of the web process's entry and preload; the rest of `src/` is in
# the web bundle.
COPY --from=runtime-deps --chown=node:node /app/apps/web/src/serve.ts /app/apps/web/src/instrument.ts ./apps/web/src/
COPY --from=runtime-deps --chown=node:node /app/apps/web/src/server ./apps/web/src/server
COPY --from=runtime-deps --chown=node:node /app/apps/web/dist ./apps/web/dist
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
# The license travels with every redistributed copy, a published image included.
COPY --chown=node:node LICENSE ./LICENSE
# sharp's prebuilt libvips (LGPL-3.0) and Mermaid's elkjs (EPL-2.0): their
# notices, the licence texts and the source of every bundled library. Regenerated by
# `pnpm -C tools/release notices`; `check:releases` holds it to the lockfile.
COPY --chown=node:node docker/third-party-notices ./THIRD_PARTY_NOTICES

# Stamped by the release workflow from the git tag; a local build says `dev`
# and never checks for releases. After the big copy, so a re-stamp of an
# unchanged tree reuses that layer.
ARG MERGEBRIEF_VERSION=dev
ARG MERGEBRIEF_REVISION=unknown
LABEL org.opencontainers.image.source="https://github.com/idan91/mergebrief" \
  org.opencontainers.image.licenses="FSL-1.1-ALv2" \
  org.opencontainers.image.version="${MERGEBRIEF_VERSION}" \
  org.opencontainers.image.revision="${MERGEBRIEF_REVISION}"
ENV SERVER_VERSION=${MERGEBRIEF_VERSION}

# Runtime marker: this image ships no harness CLI binaries, so the worker
# refuses claude-code, codex and cursor with a targeted message, and a
# check-only boot names `docker compose run --rm api migrate` as the manual
# step.
ENV MERGEBRIEF_RUNTIME=compose-worker

# Final stage only: on an install stage pnpm would skip devDependencies. The
# web tier's server render loads react, react-dom and the TanStack packages
# from node_modules, and each picks its development or production build from
# this at runtime.
ENV NODE_ENV=production

# The image's unprivileged user; no service needs a root capability.
USER node

EXPOSE 3000 3001

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["api"]
