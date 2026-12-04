import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordingMimeType } from '../src/api/recordingFormat.js';

test('prefers supported MP4 and falls back to supported WebM without renaming', () => {
  const all = { isTypeSupported: () => true };
  assert.match(recordingMimeType(true, all), /^video\/mp4/);
  assert.match(recordingMimeType(false, all), /^audio\/mp4/);
  const webm = { isTypeSupported: type => type.includes('webm') };
  assert.match(recordingMimeType(true, webm), /^video\/webm/);
  assert.match(recordingMimeType(false, webm), /^audio\/webm/);
  assert.equal(recordingMimeType(true, {}), undefined);
});
