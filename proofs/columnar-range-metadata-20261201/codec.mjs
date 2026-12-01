// Proof-only bounded encoding. Do not use as a general schema format.
const RADIX = 2 ** 21;
const MAX_START = 2 ** 32 - 1;
export const MAX_COUNT = RADIX - 1;
export function pack(start, count) {
  if (!Number.isSafeInteger(start) || start < 0 || start > MAX_START ||
      !Number.isSafeInteger(count) || count < 0 || count > MAX_COUNT)
    throw new RangeError('range exceeds proof format');
  return start * RADIX + count;
}
export function unpack(value) {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new RangeError('invalid packed range');
  return [Math.floor(value / RADIX), value % RADIX];
}
