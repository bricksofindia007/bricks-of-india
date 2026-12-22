#!/usr/bin/env bash
# Start file for a job whose code lives in the private job repository.
# Usage: start.sh <pinned commit> <entry file inside that repository>
# It fetches the private repository at the pinned commit into a fresh folder under RUNNER_TEMP and runs the entry file.
# Fails closed: if the private code cannot be read it prints one fixed line, writes nothing into the workspace, and exits 1.
set -eu
PIN="${1:?pinned commit}"
ENTRY="${2:?entry file}"
REPO_URL="${BOI_JOBS_URL:-https://github.com/bricksofindia007/boi-jobs.git}"
STOP="start: private code not readable; stopped"

if [ -z "${BOI_JOBS_READ_TOKEN:-}" ]; then
  echo "$STOP"
  exit 1
fi

DEST="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/boi-jobs.XXXXXX")"
ASKPASS='f() { echo username=x-access-token; echo "password=$BOI_JOBS_READ_TOKEN"; }; f'
if ! git -c credential.helper= -c "credential.helper=!$ASKPASS" clone -q --no-checkout "$REPO_URL" "$DEST/repo" >/dev/null 2>&1 \
  || ! git -C "$DEST/repo" checkout -q "$PIN" >/dev/null 2>&1; then
  rm -rf "$DEST"
  echo "$STOP"
  exit 1
fi

if [ ! -f "$DEST/repo/$ENTRY" ]; then
  rm -rf "$DEST"
  echo "$STOP"
  exit 1
fi

node "$DEST/repo/$ENTRY"
