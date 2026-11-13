import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAutoLoadAttachment, getImagePreviewSource } from '../src/api/mediaPolicy.js';

test('automatic media downloads have explicit size and type limits', () => {
  assert.equal(canAutoLoadAttachment({ attachmentType: 'IMAGE', fileSize: 8 * 1024 * 1024 }), true);
  assert.equal(canAutoLoadAttachment({ attachmentType: 'IMAGE', fileSize: 8 * 1024 * 1024 + 1 }), false);
  assert.equal(canAutoLoadAttachment({ attachmentType: 'AUDIO', fileSize: 2 * 1024 * 1024 }), true);
  assert.equal(canAutoLoadAttachment({ attachmentType: 'AUDIO', fileSize: 2 * 1024 * 1024 + 1 }), false);
  for (const attachmentType of ['VIDEO', 'FILE', 'UNKNOWN']) assert.equal(canAutoLoadAttachment({ attachmentType, fileSize: 1 }), false);
  for (const fileSize of [undefined, -1, Infinity, 'invalid']) assert.equal(canAutoLoadAttachment({ attachmentType: 'IMAGE', fileSize }), false);
});

test('preview metadata is opt-in, bounded and tied to the exact original file', () => {
  const attachment = { attachmentType: 'IMAGE', contentType: 'image/png', fileSize: 200000,
    url: '/api/chats/files/photo.enc', previewUrl: '/api/chats/files/photo.enc?preview=true' };
  assert.equal(getImagePreviewSource(attachment), attachment.previewUrl);
  for (const patch of [{ previewUrl: undefined }, { fileSize: 8 * 1024 * 1024 + 1 }, { fileSize: 1024 },
    { contentType: 'image/gif' }, { attachmentType: 'VIDEO' }, { previewUrl: 'https://example.invalid/photo' },
    { previewUrl: '/api/chats/files/another.enc?preview=true' }]) assert.equal(getImagePreviewSource({ ...attachment, ...patch }), null);
});
