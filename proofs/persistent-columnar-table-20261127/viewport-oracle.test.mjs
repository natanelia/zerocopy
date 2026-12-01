import assert from 'node:assert/strict';
import {test} from 'node:test';
import {bounds, mixedMatches, validateMixed} from './lane-fixture.mjs';
import {verifyVisibleReplies} from './viewport-oracle.mjs';

const row = (id, x, metadata = {}) => {
  const xy = [x, 0, x + 1, 1];
  return {id, xy, ...bounds(xy), kind: id % 4, active: true, reviewed: true,
    roadName: '道路/🛣️', speedLimit: 40, connections: [], ...metadata};
};
const old = new Map([[4, row(4, 2)], [0, row(0, 0)], [8, row(8, 4, {active: false})], [1, row(1, 0)]]);
const current = new Map(old);
current.set(0, row(0, 100, {roadName: null}));
current.set(4, row(4, 2, {reviewed: false, speedLimit: null}));
const q = {left: 0, bottom: 0, right: 10, top: 10, kind: 0, reviewedOnly: false, minimumSpeed: 0};
const rows = revision => {
  if (revision === 0) return old;
  if (revision === 1) return current;
  throw Error('unexpected revision');
};
const reference = (revision, query) => [...rows(revision).values()].filter(r => mixedMatches(r, query)).map(validateMixed).sort((a,b) => a[0]-b[0]);
const reply = (revision, query) => ({m: {revision, query}, reply: {visible: reference(revision, query)}});

test('groups only equal queries in the same revision and checks all replies', () => {
  const requests = [reply(0,q), reply(1,q), reply(0,{...q}), reply(0,{...q,kind:1}),
    reply(1,{...q,reviewedOnly:true}), reply(1,{...q,minimumSpeed:30}), reply(1,{...q,left:99,right:101})];
  assert.deepEqual(verifyVisibleReplies(requests, rows), {queries:6,replies:7});
});
test('detects a corrupted duplicate, not only the first reply', () => {
  const bad = reply(0,q);
  bad.reply.visible.pop();
  assert.throws(() => verifyVisibleReplies([reply(0,q),bad], rows), /all visible tuples mismatch/);
});
test('rejects cancellation, nonfinite query and unknown revision', () => {
  const cancelled = reply(0,q);
  cancelled.reply.cancelled = true;
  assert.throws(() => verifyVisibleReplies([cancelled],rows), /invalid oracle input/);
  assert.throws(() => verifyVisibleReplies([{m:{revision:0,query:{...q,right:Infinity}},reply:{visible:[]}}],rows), /invalid oracle input/);
  assert.throws(() => verifyVisibleReplies([{m:{revision:2,query:q},reply:{visible:[]}}],rows), /unexpected revision/);
});
test('preserves empty results and checks no-query bursts', () => {
  assert.deepEqual(verifyVisibleReplies([], rows), {queries:0,replies:0});
  assert.deepEqual(verifyVisibleReplies([reply(0,{...q,left:100,right:101})],rows), {queries:1,replies:1});
});

test('checks every late duplicate after other revision groups and detects stale results', () => {
  const requests = [reply(0,q), reply(1,q), reply(0,q), reply(1,q), reply(0,q)];
  assert.deepEqual(verifyVisibleReplies(requests, rows), {queries:2,replies:5});
  const stale = {m:{revision:1,query:q},reply:reply(0,q).reply};
  assert.throws(() => verifyVisibleReplies([...requests,stale], rows), /all visible tuples mismatch/);
  const corrupt = reply(0,q);
  corrupt.reply.visible[1][8] = 'corrupted road name';
  assert.throws(() => verifyVisibleReplies([...requests,corrupt], rows), /all visible tuples mismatch/);
});

test('rejects reordered rows and changed nested metadata in later replies', () => {
  const reordered = reply(0,q);
  reordered.reply.visible.reverse();
  assert.throws(() => verifyVisibleReplies([reply(0,q),reordered], rows), /all visible tuples mismatch/);
  const corrupted = structuredClone(reply(0,q));
  corrupted.reply.visible[0][11].push(77);
  assert.throws(() => verifyVisibleReplies([reply(0,q),corrupted], rows), /all visible tuples mismatch/);
});
