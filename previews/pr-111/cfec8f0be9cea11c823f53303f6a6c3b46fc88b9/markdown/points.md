# Coordinates and bounds

A shared numeric list can store a sequence of two-dimensional points as alternating x and y coordinates. The optional `zerocopy/geometry` and `zerocopy/numeric` modules read a snapshot directly. They work in a reader worker too.

## Measure a set of points

This example works with `zerocopy@0.2.1`. Save it as `points.mjs` and run `node points.mjs`.

```js
import { SharedList } from 'zerocopy';
import { bboxXY } from 'zerocopy/geometry';
import { countPointsInBox } from 'zerocopy/numeric';

const points = new SharedList('number').pushMany([
  1, 1,   // A
  3, 2,   // B
  8, 6,   // C
]);
const box = { minX: 0, minY: 0, maxX: 3, maxY: 3 };

console.log(bboxXY(points));               // [1, 1, 8, 6]
console.log(countPointsInBox(points, box)); // 2

const moved = points.set(0, -1);
console.log(bboxXY(moved));                // [-1, 1, 8, 6]
console.log(countPointsInBox(moved, box));  // 1
console.log(bboxXY(points));               // [1, 1, 8, 6]
```

`bboxXY` returns the smallest enclosing rectangle as `[minX, minY, maxX, maxY]`. The count includes the edges of the query box, so B at (3, 2) counts. Moving A to (−1, 1) puts it outside. The last read shows that the original list still contains A at (1, 1).

## Choose the operation

- Use `bboxXY` to fit a view around the full dataset. Save the result if the snapshot has not changed.
- Use `countPointsInBox` to count points visible in a rectangle. It scans the snapshot each time. If a worker already holds the points, only the box and result need to cross threads.
- For a single sequence of values, use [`countInRange`](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/numeric/).

Supply complete x/y pairs. An odd list length throws `RangeError`. A point with a `NaN` coordinate does not count. Reversed or `NaN` bounds return a count of zero. All comparisons use the original coordinate system.

## Hand coordinates to a renderer

When a renderer needs a contiguous buffer, `new Float64Array(points.toArray())` produces an independent array with the published package. This step copies values. You can transfer its buffer without detaching the shared collection.

The [source build](https://natanelia.github.io/zerocopy/previews/pr-111/cfec8f0be9cea11c823f53303f6a6c3b46fc88b9/docs/builds/) adds typed-array imports, reusable output buffers and `bboxXY` over an index range. Both range endpoints must be even. Each index counts an individual number and the end is exclusive. See the [range example and measurements](https://github.com/natanelia/zerocopy/blob/main/docs/geometry.md#refresh-an-edited-lane).
