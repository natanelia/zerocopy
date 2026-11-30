import assert from 'node:assert/strict';
import test from 'node:test';
import { captureReply } from './output-capture.mjs';
const fixture = () => ({step: 7, revision: 3, size: 2000, indexRows: 2000,
  points: [undefined, {id: 1, name: '道路/🛣️'}], selected: undefined,
  visible: Array.from({length: 1025}, (_, i) => [i, 2, 0, true, i, 0, i+1, 1, null, null, false, []])});
test('equivalent output and input nonmutation', async () => {
  const a = fixture(), b = structuredClone(a), expected = structuredClone(a);
  assert.deepEqual(await captureReply(a), await captureReply(b));
  assert.deepEqual(a, expected);
});
test('detects every output field and order, including block boundaries', async () => {
  const original = await captureReply(fixture());
  for (const change of [
    a => { a.step++; }, a => { a.revision++; }, a => { a.size++; }, a => { a.indexRows++; },
    a => { a.points[1].name = 'other'; }, a => { a.selected = null; },
    a => { a.visible[511][3] = false; }, a => { a.visible[512][8] = ''; },
    a => { a.visible[1024][11] = null; }, a => { a.visible.reverse(); },
    a => { a.visible.pop(); }, a => { a.visible = null; },
  ]) {
    const a = fixture(); change(a); assert.notDeepEqual(await captureReply(a), original);
  }
});
test('null, empty, invalid output are distinct', async () => {
  const a = fixture(); a.visible = null;
  const b = fixture(); b.visible = [];
  assert.notDeepEqual(await captureReply(a), await captureReply(b));
  await assert.rejects(captureReply({...a, visible: undefined}), /invalid visible output/);
});
