import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const [inputPath, limitArg] = process.argv.slice(2);
assert(inputPath, 'usage: node window-copy-attribution.mjs <roads.json> [limit]');
const bytes = readFileSync(inputPath);
const sourceHash = createHash('sha256').update(bytes).digest('hex');
const source = JSON.parse(bytes.toString('utf8'));
const limit = limitArg === undefined ? source.length : Number(limitArg);
assert(Number.isSafeInteger(limit) && limit > 0 && limit <= source.length);
const rows = source.slice(0, limit);
const rowHash = createHash('sha256');
const starts = new Float64Array(rows.length);
let totalValues = 0;
let maxRowValues = 0;
for (let i = 0; i < rows.length; i++) {
  const row = rows[i];
  assert.equal(row.id, i, `non-dense road id at ${i}`);
  assert.equal(typeof row.active, 'boolean');
  assert(Number.isSafeInteger(row.kind) && row.kind >= 0);
  assert(Array.isArray(row.xy) && row.xy.length >= 4 && row.xy.length % 2 === 0);
  rowHash.update(JSON.stringify(row)).update('\\n');
  starts[i] = totalValues;
  totalValues += row.xy.length;
  maxRowValues = Math.max(maxRowValues, row.xy.length);
}
const windows = [256, 512, 1024, 2048, 4096, 8192];
const result = {
  inputPath,
  sourceHash,
  rows: rows.length,
  prefixHash: rowHash.digest('hex'),
  geometryValues: totalValues,
  geometryBytes: totalValues * 8,
  maxRowValues,
  kinds: [],
};
for (const kind of [...new Set(rows.map(row => row.kind))].sort((a, b) => a - b)) {
  let matchingRows = 0;
  for (const row of rows) if (row.active && row.kind === kind) matchingRows++;
  const byWindow = windows.map(windowSize => {
    let winStart = 0, winEnd = 0;
    let geometryCopies = 0, geometryValuesCopied = 0, oversizedRows = 0;
    for (let id = 0; id < rows.length; id++) {
      const row = rows[id];
      if (!row.active || row.kind !== kind) continue;
      const start = starts[id], count = row.xy.length, end = start + count;
      if (count > windowSize) {
        geometryCopies++;
        geometryValuesCopied += count;
        oversizedRows++;
      } else if (start < winStart || end > winEnd) {
        winStart = start;
        winEnd = Math.min(totalValues, start + windowSize);
        geometryCopies++;
        geometryValuesCopied += winEnd - winStart;
      }
    }
    return {
      windowSize,
      geometryCopies,
      geometryValuesCopied,
      logicalBytes: geometryValuesCopied * 8,
      mib: +(geometryValuesCopied * 8 / 1048576).toFixed(3),
      oversizedRows,
    };
  });
  const baseline = byWindow.find(x => x.windowSize === 8192);
  result.kinds.push({kind, rows: matchingRows, baseline, byWindow});
}
console.log(JSON.stringify(result));
