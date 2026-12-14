
import * as api from "./shared.js";
export * from "./shared.js";
for (const key of ["JsonView","SharedDoublyLinkedList","SharedLinkedList","SharedList","SharedMap","SharedOrderedMap","SharedOrderedSet","SharedPriorityQueue","SharedQueue","SharedSet","SharedSortedMap","SharedSortedSet","SharedStack","compact","compactMany","configureMemory","doublyLinkedList","getWorkerData","initWorker","json","linkedList","list","map","orderedMap","orderedSet","priorityQueue","queue","resetDoublyLinkedList","resetLinkedList","resetMap","resetOrderedMap","resetPriorityQueue","resetQueue","resetSharedList","resetSortedMap","resetStack","set","sortedMap","sortedSet","stack"]) {
  if (api[key].name !== key) Object.defineProperty(api[key], 'name', { value: key });
}