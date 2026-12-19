#!/bin/bash
# Opt-in full game integration, separate from the portable SDK test suite.
set -euo pipefail
export THREEFOLD="$(cd "$(dirname "$0")/.." && pwd)"
cd "${BELLWETHER:-$THREEFOLD/../bellwether}"
if [[ ! -f game/main.ts || ! -x ./test.sh ]]; then
  echo 'Set BELLWETHER to a checkout of the TypeScript game.' >&2
  exit 1
fi
if [[ "${BELLWETHER_REPLAY_LOCK:-}" != "$PWD" ]]; then
  mkdir -p .build
  exec /usr/bin/lockf .build/replay.lock env BELLWETHER_REPLAY_LOCK="$PWD" "$THREEFOLD/tools/test-bellwether.sh"
fi
if find game content native -type f \( -name '*.lua' -o -name '*.script' -o -name '*.gui_script' -o -name '*.render_script' \) | grep .; then
  echo 'Game runtime sources must be TypeScript.' >&2
  exit 1
fi
export ROOM=0 GRAY=0 FAST=1 CAMPAIGN_TEST=1 EAST_ROUTE=1 NORTH=1 ALL_SITES=1 OUTCOME=1
unset NORTH_ONLY SURVEY NORTH_SURVEY BELOW_SURVEY PATROL_ROUTE EAST_SERVICE EAST_REPORT HOT_GRATE
export BUILD=ts-acceptance
node tests/contracts.mjs
./test.sh
for suite in options districts underground north render; do
  lua "tests/$suite.lua"
done
for checkpoint in 'chest light inspection' 'room' 'day' 'night' 'save' 'riverside delivery' 'city delivery' 'all recoveries' 'disclosure' 'reset'; do
  grep -F "PASS $checkpoint" "artifacts/$BUILD.log"
done
echo 'Bellwether full campaign passed in Defold.'
