#!/usr/bin/env bash
# Runs a workflow step's commands with their output kept out of the public log (ORDER 36 A1a).
#
# Use it in a step, with the commands as a here-document on stdin:
#   bash "$GITHUB_WORKSPACE/scripts/ci/run-quiet.sh" "<step label>" <<'QUIET'
#   <commands>
#   QUIET
#
# Public log: "<label>: started", then "<label>: finished" or "<label>: failed with exit code N".
# Annotation lines (starting with "::") pass through, after the same redaction.
# The step's exit code is the command's own exit code.
#
# Detail: the full output is kept only on failure, or when the run is started by hand with
# QUIET_DETAIL=1. It is stored in the private repository through push-to-boi-ops.sh under
# job-detail/<workflow>/<run id>, after the value of every variable whose name ends in KEY,
# TOKEN, SECRET, PASSWORD or URL is replaced. A successful run stores nothing. If the private
# store cannot be reached, push-to-boi-ops.sh says so and no detail is printed.
#
# QUIET_STORE_DIR (tests only): copy the redacted detail to this directory instead of pushing it.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
LABEL="${1:-step}"
SAFE_LABEL="$(printf '%s' "$LABEL" | tr -c 'A-Za-z0-9._-' '-')"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cat > "$WORK/body.sh"

echo "$LABEL: started"
bash -e -o pipefail "$WORK/body.sh" > "$WORK/out.txt" 2>&1 < /dev/null
RC=$?

mkdir -p "$WORK/detail"
node "$HERE/run-quiet-redact.mjs" "$WORK/out.txt" "$WORK/detail/$SAFE_LABEL.txt" || : > "$WORK/detail/$SAFE_LABEL.txt"
grep '^::' "$WORK/detail/$SAFE_LABEL.txt" 2>/dev/null || true

if [ "$RC" -eq 0 ]; then
  echo "$LABEL: finished"
else
  echo "$LABEL: failed with exit code $RC"
fi

if [ "$RC" -ne 0 ] || [ "${QUIET_DETAIL:-}" = "1" ]; then
  if [ -n "${QUIET_STORE_DIR:-}" ]; then
    mkdir -p "$QUIET_STORE_DIR"
    cp "$WORK/detail/$SAFE_LABEL.txt" "$QUIET_STORE_DIR/$SAFE_LABEL.txt"
  else
    WF="$(printf '%s' "${GITHUB_WORKFLOW:-local}" | tr -c 'A-Za-z0-9._-' '-')"
    bash "$HERE/push-to-boi-ops.sh" "$WORK/detail" "job-detail/$WF/${GITHUB_RUN_ID:-local}"
  fi
fi
exit "$RC"
