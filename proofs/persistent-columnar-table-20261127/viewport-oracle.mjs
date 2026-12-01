import {mixedMatches, validateMixed} from './lane-fixture.mjs';

// Verification only. Group by actual query and revision, never by worker lane.
// Check every reply independently; retain only one expected result at a time.
export function verifyVisibleReplies(records, rowsForRevision) {
  const groups = new Map();
  for (const {m, reply} of records) {
    const q = m.query;
    if (reply.cancelled || !Number.isSafeInteger(m.revision) || !q ||
        ![q.left, q.bottom, q.right, q.top, q.kind, q.minimumSpeed].every(Number.isFinite) ||
        typeof q.reviewedOnly !== 'boolean') throw Error('invalid oracle input');
    const key = JSON.stringify([m.revision, q]);
    let group = groups.get(key);
    if (!group) {
      group = {revision: m.revision, query: q, replies: []};
      groups.set(key, group);
    }
    group.replies.push(reply);
  }
  for (const {revision, query, replies} of groups.values()) {
    const oracle = [];
    for (const row of rowsForRevision(revision).values()) {
      if (mixedMatches(row, query)) oracle.push(validateMixed(row));
    }
    oracle.sort((a, b) => a[0] - b[0]);
    const expected = JSON.stringify(oracle);
    for (const reply of replies) {
      if (JSON.stringify(reply.visible) !== expected) throw Error('all visible tuples mismatch');
    }
  }
  return {queries: groups.size, replies: records.length};
}
