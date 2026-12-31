#!/usr/bin/env bash
# usage: lint-concurrently.sh
# Runs every step of the root `lint` script at once, prints each step's output
# under its own heading, and fails when any step failed. The steps only read
# the tree and keep separate caches; one that writes a file another reads
# cannot join the chain.
set -euo pipefail
cd "$(dirname "$0")/../.."
PATH="$PWD/node_modules/.bin:$PATH"

chain="$(jq -er '.scripts.lint' package.json)"
if grep -qE '\|\||[;(){}]' <<<"$chain"; then
  echo "::error::the root lint script is no longer a plain && chain"
  exit 1
fi

logs="$(mktemp -d)"
trap 'rm -rf "$logs"' EXIT
steps=()
pids=()
while IFS= read -r step; do
  sh -c "$step" >"$logs/${#pids[@]}" 2>&1 &
  pids+=($!)
  steps+=("$step")
done < <(jq -r '.scripts.lint | split(" && ")[]' package.json)
if [ "${#pids[@]}" -eq 0 ]; then
  echo "::error::the root lint script has no steps"
  exit 1
fi

# Waits by process id: `wait -n` loses the id and status of a step a signal killed.
failed=0
for index in "${!pids[@]}"; do
  status=0
  wait "${pids[$index]}" || status=$?
  echo "::group::${steps[$index]} (exit $status)"
  cat "$logs/$index"
  echo "::endgroup::"
  if [ "$status" -ne 0 ]; then
    echo "::error::${steps[$index]} failed with exit code $status"
    failed=1
  fi
done
exit "$failed"
