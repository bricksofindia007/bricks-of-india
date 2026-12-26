#!/usr/bin/env bash
# Start file for a job whose code lives in the private job repository.
# Usage: start.sh <pinned commit, full 40 characters> <entry file inside that repository>
# Fetch mode: start.sh --fetch <pinned commit> <file> [file...]
#   copies only the listed files into $RUNNER_TEMP/boi-jobs-files, keeping their paths, and prints nothing on success.
#   Any language can then read them; no code from the repository is run.
# It fetches the private repository at the pinned commit into a fresh folder under RUNNER_TEMP and runs the entry file.
# The read token is used only for the fetch: it is removed from the environment before the entry file runs.
# Fails closed: a bad pin, an unreadable repository, a missing commit or a missing entry file each print one fixed
# line, remove what was created, write nothing into the workspace and exit 1.
set -eu
if [ "${1:-}" = "--fetch" ]; then
  shift
  PIN="${1:-}"; shift || true
  STOP="start: private code not readable; stopped"
  if [ -z "${BOI_JOBS_READ_TOKEN:-}" ] || [ "$#" -eq 0 ]; then echo "$STOP"; exit 1; fi
  if ! printf "%s" "$PIN" | grep -Eq "^[0-9a-f]{40}$"; then echo "$STOP"; exit 1; fi
  for F in "$@"; do
    case "$F" in /*|*..*|"") echo "$STOP"; exit 1;; esac
  done
  WORK="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/boi-jobs.XXXXXX")"
  OUT="${BOI_FETCH_OUT:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/boi-jobs-files}"  # optional: a second fetch in one job names its own folder
  ASKPASS='f() { echo username=x-access-token; echo "password=$BOI_JOBS_READ_TOKEN"; }; f'
  if ! git -c credential.helper= -c "credential.helper=!$ASKPASS" clone -q --no-checkout "${BOI_JOBS_URL:-https://github.com/bricksofindia007/boi-jobs.git}" "$WORK/repo" >/dev/null 2>&1 \
    || ! git -C "$WORK/repo" checkout -q "$PIN" >/dev/null 2>&1; then
    rm -rf "$WORK"; echo "$STOP"; exit 1
  fi
  rm -rf "$OUT"; mkdir -p "$OUT"
  for F in "$@"; do
    if [ ! -f "$WORK/repo/$F" ] || [ -L "$WORK/repo/$F" ]; then rm -rf "$WORK" "$OUT"; echo "$STOP"; exit 1; fi
    mkdir -p "$OUT/$(dirname "$F")"; cp "$WORK/repo/$F" "$OUT/$F"
  done
  rm -rf "$WORK"
  exit 0
fi
PIN="${1:-}"
ENTRY="${2:-}"
REPO_URL="${BOI_JOBS_URL:-https://github.com/bricksofindia007/boi-jobs.git}"
STOP="start: private code not readable; stopped"

if [ -z "${BOI_JOBS_READ_TOKEN:-}" ] || [ -z "$ENTRY" ]; then
  echo "$STOP"
  exit 1
fi
if ! printf '%s' "$PIN" | grep -Eq '^[0-9a-f]{40}$'; then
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

# The job's own code must never see the token.
exec env -u BOI_JOBS_READ_TOKEN node "$DEST/repo/$ENTRY"
