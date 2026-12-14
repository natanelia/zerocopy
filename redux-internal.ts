import { arenaOf } from './arena';
import { collectionConstructors } from './shared-registry';

export { collectionConstructors };
export type CollectionKind = keyof typeof collectionConstructors;
export type SharedCollection = InstanceType<(typeof import('./shared'))[CollectionKind]>;
const prototypes = new Map<object, CollectionKind>(
  Object.entries(collectionConstructors).map(([name, C]) => [C.prototype, name as CollectionKind]),
);

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || prototype === Object.prototype;
}

/** Exact public classes only. A frozen object with a forged prototype is not a snapshot. */
export function collectionKind(value: unknown): CollectionKind | undefined {
  if (value === null || typeof value !== 'object' || !Object.isFrozen(value)) return undefined;
  const kind = prototypes.get(Object.getPrototypeOf(value));
  if (!kind) return undefined;
  try { arenaOf(value); return kind; } catch { return undefined; }
}

export function isSharedCollection(value: unknown): value is SharedCollection {
  return collectionKind(value) !== undefined;
}
export { isSharedCollection as isZerocopyCollection };
