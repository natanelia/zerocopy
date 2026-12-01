// Proof-only helper for already-owned, finite numeric column edits.
// Preserve the caller's input array, and publish only the final list.
// Not a generic SharedList API: invalid indexes/values are rejected.
export function setManyBounded(list, entries) {
  if (entries.length <= 4096) return list.setMany(entries);
  const unique = new Map();
  for (const [index, value] of entries) {
    if (!Number.isInteger(index) || index < 0 || index >= list.size || !Number.isFinite(value)) {
      throw new RangeError('Invalid numeric patch');
    }
    unique.set(index, value);
  }
  const sorted = Array.from(unique).sort((a, b) => a[0] - b[0]);
  let next = list;
  for (let start = 0; start < sorted.length;) {
    let end = Math.min(start + 4096, sorted.length);
    // Never copy one persistent leaf twice in a transaction.
    if (end < sorted.length) {
      const nextLeaf = Math.floor(sorted[end][0] / 32);
      while (Math.floor(sorted[end - 1][0] / 32) === nextLeaf) end--;
    }
    next = next.setMany(sorted.slice(start, end));
    start = end;
  }
  return next;
}
