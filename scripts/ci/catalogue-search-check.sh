#!/usr/bin/env bash
# Catalogue Health Audit: the live search check. An empty or unreachable answer is retried
# (3 attempts, 20 seconds apart) before the check fails. A 403 to the runner is UNVERIFIED at once: a refusal is not
# an answer, so retrying it does not help.
# Usage: catalogue-search-check.sh <url>. Reads BOI_MONITOR_KEY from the environment.
# Overrides for tests: SEARCH_ATTEMPTS, SEARCH_WAIT (seconds), CURL (the curl command).
set -u
URL="${1:?url required}"
ATTEMPTS="${SEARCH_ATTEMPTS:-3}"
WAIT="${SEARCH_WAIT:-20}"
for i in $(seq 1 "$ATTEMPTS"); do
  F=$(mktemp)
  CODE=$(${CURL:-curl} -s -H "X-BOI-Monitor: ${BOI_MONITOR_KEY:-}" -o "$F" -w '%{http_code}' --max-time 30 "$URL") || true
  if [ "$CODE" = "403" ]; then
    rm -f "$F"
    echo "UNVERIFIED: $URL returned HTTP 403 to the runner (not an answer from the site)"
    exit 1
  fi
  if [ "$CODE" = "200" ]; then
    COUNT=$(node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{console.log(JSON.parse(d).total??0)}catch(e){console.log(0)}})" < "$F")
    rm -f "$F"
    if [ "${COUNT:-0}" -gt 0 ] 2>/dev/null; then
      echo "Search: $COUNT results (attempt $i of $ATTEMPTS)"
      exit 0
    fi
    echo "attempt $i of $ATTEMPTS: 0 results"
  else
    rm -f "$F"
    echo "attempt $i of $ATTEMPTS: HTTP ${CODE:-none}"
  fi
  if [ "$i" -lt "$ATTEMPTS" ]; then sleep "$WAIT"; fi
done
echo "FAIL: $URL gave no results after $ATTEMPTS attempts"
exit 1
