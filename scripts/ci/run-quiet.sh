#!/usr/bin/env bash
# Runs a workflow step's commands with their output kept out of the public log.
#
# Use it inside a step's run text, with the commands as a here-document on stdin:
#   bash "$GITHUB_WORKSPACE/scripts/ci/run-quiet.sh" "<step label>" <<'QUIET'
#   <commands>
#   QUIET
#
# Public log: "<label>: started", then "<label>: finished" or "<label>: failed with exit code N".
# Each annotation line (starting with "::") is replaced by "<label>: see the private detail".
# "::add-mask::" lines pass through unchanged and are never kept. The exit code is the command's own.
#
# Detail: when the command fails, or QUIET_DETAIL=1, the output is kept in
# ${RUNNER_TEMP}/run-quiet-detail/ after the value of every variable whose name ends in KEY,
# TOKEN, SECRET, PASSWORD or URL is replaced. A later step of the job stores that folder with
# run-quiet-store.sh. Nothing is printed from the detail.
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

node "$HERE/run-quiet-redact.mjs" "$WORK/out.txt" "$WORK/redacted.txt" || : > "$WORK/redacted.txt"
while IFS= read -r line; do
  case "$line" in
    "::add-mask::"*) printf '%s\n' "$line" ;;
    "::"*) echo "$LABEL: see the private detail" ;;
  esac
done < "$WORK/redacted.txt"

if [ "$RC" -eq 0 ]; then
  echo "$LABEL: finished"
else
  echo "$LABEL: failed with exit code $RC"
fi

if [ "$RC" -ne 0 ] || [ "${QUIET_DETAIL:-}" = "1" ]; then
  DETAIL_DIR="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/run-quiet-detail"
  mkdir -p "$DETAIL_DIR"
  grep -v '^::add-mask::' "$WORK/redacted.txt" > "$DETAIL_DIR/$SAFE_LABEL.txt" || true
fi
exit "$RC"
