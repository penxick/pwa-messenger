import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAutoLoadAttachment } from '../src/api/mediaPolicy.js';

test('automatic media downloads have explicit size and type limits', () => {
  assert.equal(canAutoLoadAttachment({ attachmentType: 'IMAGE', fileSize: 8 * 1024 * 1024 }), true);
  assert.equal(canAutoLoadAttachment({ attachmentType: 'IMAGE', fileSize: 8 * 1024 * 1024 + 1 }), false);
  assert.equal(canAutoLoadAttachment({ attachmentType: 'AUDIO', fileSize: 2 * 1024 * 1024 }), true);
  assert.equal(canAutoLoadAttachment({ attachmentType: 'AUDIO', fileSize: 2 * 1024 * 1024 + 1 }), false);
  for (const attachmentType of ['VIDEO', 'FILE', 'UNKNOWN']) assert.equal(canAutoLoadAttachment({ attachmentType, fileSize: 1 }), false);
  for (const fileSize of [undefined, -1, Infinity, 'invalid']) assert.equal(canAutoLoadAttachment({ attachmentType: 'IMAGE', fileSize }), false);
});
