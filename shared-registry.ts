import { SharedMap } from './shared-map';
import { SharedList } from './shared-list';
import { SharedSet } from './shared-set';
import { SharedStack } from './shared-stack';
import { SharedQueue } from './shared-queue';
import { SharedLinkedList } from './shared-linked-list';
import { SharedDoublyLinkedList } from './shared-doubly-linked-list';
import { SharedOrderedMap } from './shared-ordered-map';
import { SharedOrderedSet } from './shared-ordered-set';
import { SharedSortedMap } from './shared-sorted-map';
import { SharedSortedSet } from './shared-sorted-set';
import { SharedPriorityQueue } from './shared-priority-queue';

// The registry checks class identity, not its generic value parameter.
// Explicit erasure avoids InstanceType inferring string (whose ValueOf is never).
export const collectionConstructors = Object.freeze({
  SharedMap: SharedMap<any>,
  SharedList: SharedList<any>,
  SharedSet: SharedSet<string | number>,
  SharedStack: SharedStack<any>,
  SharedQueue: SharedQueue<any>,
  SharedLinkedList: SharedLinkedList<any>,
  SharedDoublyLinkedList: SharedDoublyLinkedList<any>,
  SharedOrderedMap: SharedOrderedMap<any>,
  SharedOrderedSet: SharedOrderedSet<string | number>,
  SharedSortedMap: SharedSortedMap<any>,
  SharedSortedSet: SharedSortedSet<string | number>,
  SharedPriorityQueue: SharedPriorityQueue<any>,
});
const constructorEntries = Object.entries(collectionConstructors);
export type SharedStructure = InstanceType<(typeof collectionConstructors)[keyof typeof collectionConstructors]>;

/** Transport and compaction accept subclasses of the public collections. */
export function structureName(value: unknown): string | undefined {
  for (const entry of constructorEntries) if (value instanceof entry[1]) return entry[0];
}
