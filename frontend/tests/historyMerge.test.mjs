import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeHistory } from '../src/api/historyMerge.js';

test('empty unchanged delta reuses initialized history without visiting messages', () => {
  const previous = { initialized: true, clearedThroughMessageId: 0, recipientReadThrough: 0,
    items: new Proxy([], { get() { throw new Error('Unchanged messages must not be traversed'); } }) };
  assert.equal(mergeHistory(previous, { items: [] }, 1), previous);
});

test('empty deltas still apply read and clear cursors and initialize cached history', () => {
  const previous = { initialized: true, items: [{ id: 1, sender: { id: 1 } }, { id: 2, sender: { id: 2 } }] };
  const read = mergeHistory(previous, { items: [], recipientReadThrough: 1 }, 1);
  assert.equal(read.items[0].readByRecipient, true);
  const cleared = mergeHistory(read, { items: [], clearedThroughMessageId: 1 }, 1);
  assert.deepEqual(cleared.items.map(item => item.id), [2]);
  assert.equal(mergeHistory({ items: [], initialized: false }, { items: [] }, 1).initialized, true);
  assert.equal(previous.items[0].readByRecipient, undefined);
});

test('late previous-revision pages cannot restore removed content or an old pin', () => {
  const current = { initialized: true, items: [{ id: 13 }], historyRevision: 4, pinnedMessage: null };
  const late = { items: [{ id: 12, text: 'was removed' }], historyRevision: 3, pinnedMessage: { id: 12 } };
  assert.equal(mergeHistory(current, late, 1), current);
});
