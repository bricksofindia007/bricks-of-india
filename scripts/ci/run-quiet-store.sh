#!/usr/bin/env bash
# Stores the detail kept by run-quiet.sh in the private repository, one commit per run.
# Runs as the last step of a job, with BOI_OPS_TOKEN in its environment only. Prints no detail.
# Without the token, push-to-boi-ops.sh says so and nothing is stored.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DETAIL_DIR="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/run-quiet-detail"
if [ ! -d "$DETAIL_DIR" ] || [ -z "$(ls -A "$DETAIL_DIR" 2>/dev/null)" ]; then
  echo "run-quiet: no detail to store"
  exit 0
fi
WF="$(printf '%s' "${GITHUB_WORKFLOW:-local}" | tr -c 'A-Za-z0-9._-' '-')"
bash "$HERE/push-to-boi-ops.sh" "$DETAIL_DIR" "job-detail/$WF/${GITHUB_RUN_ID:-local}"
exit 0
