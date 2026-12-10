#!/usr/bin/env bash
# Runs several CI checks at the same time and reports each one separately.
#
#   scripts/ci/parallel.sh 'Typecheck=pnpm typecheck:app' 'Tests=pnpm test' …
#
# Each argument is `Label=command` (run with `bash -c`). Every check runs to the end even if
# another fails, so one run reports ALL the failures, not just the first. Each check's output
# is buffered and printed afterwards in its own collapsible group (not interleaved), with its
# exit status and duration; a failed check also gets an `::error::` annotation. The script
# exits non-zero if any check failed.
#
# The checks run on one runner, so they must not write the same files: run shared
# prerequisites (e.g. `pnpm core:build`) before calling this.
set -uo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: $0 'Label=command' ['Label=command' …]" >&2
  exit 2
fi

logs="$(mktemp -d)"
trap 'rm -rf "$logs"' EXIT

labels=()
pids=()
starts=()
for spec in "$@"; do
  label="${spec%%=*}"
  command="${spec#*=}"
  if [ -z "$label" ] || [ "$label" = "$spec" ]; then
    echo "Malformed check (expected Label=command): $spec" >&2
    exit 2
  fi
  index="${#labels[@]}"
  labels+=("$label")
  starts+=("$SECONDS")
  (
    bash -c "$command"
    status=$?
    echo "$SECONDS" >"$logs/$index.end"
    exit "$status"
  ) >"$logs/$index.log" 2>&1 &
  pids+=("$!")
done

failed=0
summary=()
for index in "${!pids[@]}"; do
  wait "${pids[$index]}"
  status=$?
  elapsed=$(($(cat "$logs/$index.end" 2>/dev/null || echo "$SECONDS") - starts[index]))
  label="${labels[$index]}"
  if [ "$status" -eq 0 ]; then
    summary+=("✓ $label (${elapsed}s)")
    echo "::group::✓ $label"
  else
    failed=1
    summary+=("✗ $label (exit $status, ${elapsed}s)")
    echo "::group::✗ $label (exit $status)"
  fi
  cat "$logs/$index.log"
  echo "::endgroup::"
  if [ "$status" -ne 0 ]; then
    # Outside the group as well, so the failure is visible without expanding anything.
    echo "::error title=$label failed::$label exited with status $status"
    tail -n 30 "$logs/$index.log"
  fi
done

printf '%s\n' "${summary[@]}"
exit "$failed"
