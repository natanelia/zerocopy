#!/usr/bin/env bash
# From the candidate root, pass a separate built baseline and a fresh output directory.
set -eu
base=$(cd "${1:?missing baseline}" && pwd)
mkdir "${2:?missing output directory}"
out=$(cd "$2" && pwd)
here=$(pwd)
export N=10000 SAMPLES=15
unset CASE_FILTER SOURCE_COMMIT
builds='SharedMap:set,SharedList:push,SharedStack:push,SharedQueue:enqueue,SharedLinkedList:append,SharedLinkedList:prepend,SharedDoublyLinkedList:append,SharedDoublyLinkedList:prepend,SharedOrderedMap:set,SharedSortedMap:set'
for ROUND in 1 2 3; do
  export ROUND
  order='before after'
  if [ "$ROUND" = 2 ]; then order='after before'; fi
  for label in $order; do
    (
      if [ "$label" = before ]; then
        cd "$base"
        SOURCE_COMMIT=$(git rev-parse HEAD)
        export SOURCE_COMMIT
      fi
      mkdir -p "$out/$label"
      INCLUDE_ARENA_SETUP=0 bun proofs/readme-libraries.ts "$out/$label/run$ROUND.json"
      INCLUDE_ARENA_SETUP=1 CASE_FILTER="$builds" bun proofs/readme-libraries.ts "$out/$label/first$ROUND.json"
      bun proofs/hot-path-workloads.ts "$out/$label/hot$ROUND.json"
    )
  done
done
node proofs/run-map-set.mjs "$out/map-set.json" "$base"
MAP_SET_BASELINE="$base" node proofs/run-map-set-cross-runtime.mjs "$out/cross.json"
for runtime in node bun; do
  "$runtime" proofs/collection-timings-20261215/scan.mjs "$base" "$here" > "$out/scan-$runtime.json"
  "$runtime" proofs/collection-timings-20261215/sequence.mjs "$base" "$here" > "$out/sequence-$runtime.json"
  "$runtime" proofs/collection-timings-20261215/sequence.mjs "$here" "$base" > "$out/sequence-$runtime-2.json"
  "$runtime" proofs/collection-timings-20261215/sequence.mjs "$base" "$here" > "$out/sequence-$runtime-3.json"
done
node proofs/collection-timings-20261215/report.mjs "$out"
