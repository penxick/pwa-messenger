import { devices, expect, test } from '@playwright/test';

const owner = { id: 1, username: 'Media Owner' };
const peer = { id: 2, username: 'Media Peer', publicId: 'media_peer' };
const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=', 'base64');

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

async function openChat(page, { messages = [], onUpload = async () => ({}), onStatus, onFile = async () => ({ body: png, contentType: 'image/png' }) } = {}) {
  await page.addInitScript(user => {
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('authToken', 'synthetic-chat-media-session');
  }, owner);
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/chats/7/attachments') return onUpload(route);
    if (onStatus && (path === '/api/chats/7/media-views' || path.endsWith('/media-view'))) return onStatus(route);
    if (path.startsWith('/api/chats/files/')) {
      const result = await onFile(route);
      return route.fulfill({ status: result.status || 200, contentType: result.contentType || 'application/octet-stream', body: result.body || '' });
    }
    let data = {};
    if (path === '/api/chats/user/1') data = [chat];
    else if (path === '/api/chats/7') data = chat;
    else if (path === '/api/chats/7/messages/page') data = {
      items: messages,
      hasMore: false,
      nextBefore: messages.at(-1)?.id || 1,
      historyRevision: 1,
      clearedThroughMessageId: 0,
      recipientReadThrough: 0,
    };
    else if (path === '/api/chats/7/messages') data = messages;
    else if (path === '/api/users/1/profile') data = owner;
    else if (path === '/api/users/2/public-profile') data = peer;
    else if (path === '/api/presence/batch') data = { 2: true };
    return route.fulfill({ json: data });
  });
  await page.goto('/chats/7');
}

function sentMessage(fileName, id) {
  const extension = fileName.split('.').at(-1).toLowerCase();
  const attachmentType = ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(extension) ? 'IMAGE'
    : ['mp4', 'mov', 'webm'].includes(extension) ? 'VIDEO' : 'FILE';
  return {
    id,
    chatId: 7,
    sender: owner,
    text: null,
    attachments: [{
      id,
      fileName,
      contentType: attachmentType === 'IMAGE' ? 'image/png' : attachmentType === 'VIDEO' ? 'video/mp4' : 'application/octet-stream',
      fileSize: 120,
      attachmentType,
      url: `/api/chats/files/${id}.enc`,
    }],
  };
}

function multipartFileName(request) {
  return request.postDataBuffer().toString('latin1').match(/filename="([^"]+)"/)?.[1];
}

function multipartField(request, name) {
  return request.postDataBuffer().toString('latin1').match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r\\n]+)`))?.[1];
}

const selectedFilesDraft = async ({ page }) => {
  const uploads = [];
  await openChat(page, {
    onUpload: async route => {
      uploads.push(multipartFileName(route.request()));
      return route.fulfill({ json: sentMessage(uploads.at(-1), 50 + uploads.length) });
    },
  });

  const picker = page.locator('input[type="file"]');
  await picker.setInputFiles([
    { name: 'photo.png', mimeType: 'image/png', buffer: png },
    { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('video fixture') },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') },
  ]);

  await expect(page.getByText('photo.png', { exact: true })).toBeVisible();
  await expect(page.getByText('clip.mp4', { exact: true })).toBeVisible();
  await expect(page.getByText('notes.txt', { exact: true })).toBeVisible();
  await expect(page.getByText('TXT · 5 Б', { exact: true })).toBeVisible();
  expect(uploads).toEqual([]);

  await page.getByRole('button', { name: 'Удалить вложение clip.mp4' }).click();
  await expect(page.getByText('clip.mp4', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Отменить вложения' }).click();
  await expect(page.getByText('photo.png', { exact: true })).toHaveCount(0);
  await expect(page.getByText('notes.txt', { exact: true })).toHaveCount(0);
  expect(uploads).toEqual([]);

  await picker.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') });
  expect(uploads).toEqual([]);
  await page.getByRole('button', { name: 'Отправить вложения' }).click();
  await expect.poll(() => uploads.length).toBe(1);
  expect(uploads).toEqual(['notes.txt']);
  await expect(page.getByText('notes.txt', { exact: true })).toHaveCount(0);
};

const canceledReplyDraft = async ({ page }) => {
  const originalMessage = { id: 1, chatId: 7, sender: peer, text: 'Reply target', attachments: [], createdAt: '2026-11-21T12:00:00Z' };
  let replyToMessageId = 'not-sent';
  await openChat(page, {
    messages: [originalMessage],
    onUpload: async route => {
      replyToMessageId = multipartField(route.request(), 'replyToMessageId');
      return route.fulfill({ json: sentMessage('notes.txt', 99) });
    },
  });

  await page.locator('[data-message-id="1"]').click({ button: 'right' });
  await page.getByRole('button', { name: 'Ответить', exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') });
  await page.getByRole('button', { name: 'Отменить ответ', exact: true }).click();
  await page.getByRole('button', { name: 'Отправить вложения' }).click();

  await expect.poll(() => replyToMessageId).toBeUndefined();
};

const partialUploadRetry = async ({ page }) => {
  const uploads = [];
  const attempts = new Map();
  const originalMessage = { id: 1, chatId: 7, sender: peer, text: 'Reply target', attachments: [], createdAt: '2026-11-21T12:00:00Z' };
  await openChat(page, {
    messages: [originalMessage],
    onUpload: async route => {
      const request = route.request();
      const fileName = multipartFileName(request);
      uploads.push({ fileName, replyToMessageId: multipartField(request, 'replyToMessageId') });
      const count = (attempts.get(fileName) || 0) + 1;
      attempts.set(fileName, count);
      if (fileName === 'clip.mp4' && count === 1) {
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Synthetic upload failure' }) });
      }
      return route.fulfill({ json: sentMessage(fileName, 80 + uploads.length) });
    },
  });

  await page.locator('[data-message-id="1"]').click({ button: 'right' });
  await page.getByRole('button', { name: 'Ответить', exact: true }).click();
  const composer = page.getByRole('textbox', { name: 'Сообщение' });
  await composer.fill('Text stays separate');
  await page.locator('input[type="file"]').setInputFiles([
    { name: 'photo.png', mimeType: 'image/png', buffer: png },
    { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('video fixture') },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') },
  ]);

  await expect(page.getByText('Ответ на сообщение', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Отправить вложения' }).click();

  await expect(page.getByLabel('photo.png: отправлено')).toBeVisible();
  await expect(page.getByLabel('clip.mp4: ошибка отправки')).toBeVisible();
  await expect(page.getByLabel('notes.txt: отправлено')).toBeVisible();
  expect(uploads.map(item => item.fileName)).toEqual(['photo.png', 'clip.mp4', 'notes.txt']);
  expect(uploads.map(item => item.replyToMessageId)).toEqual(['1', '1', '1']);
  await expect(composer).toHaveValue('Text stays separate');
  await expect(page.getByText('Ответ на сообщение', { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Повторить отправку вложений' }).click();
  await expect.poll(() => uploads.length).toBe(4);
  expect(uploads.map(item => item.fileName)).toEqual(['photo.png', 'clip.mp4', 'notes.txt', 'clip.mp4']);
  expect(uploads[3].replyToMessageId).toBe('1');
  await expect(page.getByRole('button', { name: 'Отправить вложения' })).toHaveCount(0);
  await expect(composer).toHaveValue('Text stays separate');
};

const imageOriginalViewer = async ({ page }) => {
  const attachment = {
    id: 9,
    fileName: 'photo.png',
    contentType: 'image/png',
    fileSize: 200_000,
    attachmentType: 'IMAGE',
    url: '/api/chats/files/photo.enc',
    previewUrl: '/api/chats/files/photo.enc?preview=true',
  };
  const message = { id: 1, chatId: 7, sender: peer, text: 'Photo', attachments: [attachment], createdAt: '2026-11-21T12:00:00Z' };
  const files = [];
  await openChat(page, {
    messages: [message],
    onFile: async route => {
      files.push(new URL(route.request().url()).searchParams.get('preview') === 'true' ? 'preview' : 'original');
      return { body: png, contentType: 'image/png' };
    },
  });

  const image = page.getByAltText('photo.png');
  await expect(image).toBeVisible();
  await expect.poll(() => files.length).toBe(1);
  expect(files).toEqual(['preview']);
  const bounds = await image.boundingBox();
  expect(bounds.width).toBeLessThanOrEqual(240);
  await page.getByRole('button', { name: 'Открыть оригинал photo.png' }).click();
  await expect(page.getByRole('dialog', { name: 'Оригинал фото' })).toBeVisible();
  await expect.poll(() => files.length).toBe(2);
  expect(files).toEqual(['preview', 'original']);
  await page.getByRole('button', { name: 'Закрыть оригинал' }).click();
  await expect(page.getByRole('dialog', { name: 'Оригинал фото' })).toHaveCount(0);
};

const videoPlaybackAndFallback = async ({ page, context, baseURL }, testInfo) => {
  await context.grantPermissions(['microphone', 'camera'], { origin: new URL(baseURL).origin });
  await page.goto('/');
  const videoFixture = await page.evaluate(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    const candidates = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    const mimeType = candidates.find(type => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks = [];
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    const complete = new Promise(resolve => recorder.onstop = async () => {
      stream.getTracks().forEach(track => track.stop());
      const blob = new Blob(chunks, { type: recorder.mimeType });
      resolve({ type: recorder.mimeType, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) });
    });
    recorder.start();
    await new Promise(resolve => setTimeout(resolve, 1200));
    recorder.stop();
    return complete;
  });
  const videoBytes = Buffer.from(videoFixture.bytes);
  let viewed = false;
  let marks = 0;
  let videoDownloads = 0;
  const messages = [
    {
      id: 1, chatId: 7, sender: peer, text: '', createdAt: '2026-11-21T12:00:00Z',
      attachments: [{ id: 10, fileName: 'round-video.webm', contentType: 'video/webm', fileSize: 128, attachmentType: 'VIDEO', url: '/api/chats/files/round-video.enc', posterUrl: '/api/chats/files/round-video.enc?poster=true', mediaDurationSeconds: 1 }],
    },
    {
      id: 2, chatId: 7, sender: peer, text: '', createdAt: '2026-11-21T12:01:00Z',
      attachments: [{ id: 11, fileName: 'clip.mp4', contentType: 'video/mp4', fileSize: 128, attachmentType: 'VIDEO', url: '/api/chats/files/clip.enc' }],
    },
  ];
  await openChat(page, { messages, onFile: async route => {
    if (new URL(route.request().url()).searchParams.has('poster')) return { body: png, contentType: 'image/png' };
    videoDownloads += 1;
    return { body: videoBytes, contentType: videoFixture.type };
  }, onStatus: route => {
    if (route.request().method() === 'PUT') { viewed = true; marks += 1; return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: { 1: { mediaViewed: viewed, mediaViewedByRecipient: false } } });
  } });

  const bubble = page.locator('[data-message-id="1"] .penx-chat-message');
  await expect(bubble).toHaveClass(/penx-chat-message--round/);
  expect(await bubble.evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  await expect(page.locator('.penx-round-poster')).toBeVisible();
  await expect(page.getByLabel('Не просмотрено', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('round-before-download.png') });
  expect(videoDownloads).toBe(0);
  expect(marks).toBe(0);

  await page.getByRole('button', { name: 'Загрузить видеосообщение' }).click();
  const roundVideo = page.locator('.penx-round-video');
  await expect(roundVideo).toBeVisible();
  await expect(roundVideo).toHaveAttribute('playsinline', '');
  await expect.poll(() => roundVideo.evaluate(video => video.readyState)).toBeGreaterThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath('round-ready.png') });
  expect(marks).toBe(0);
  const roundBounds = await roundVideo.boundingBox();
  expect(Math.abs(roundBounds.width - roundBounds.height)).toBeLessThan(1);
  expect(await roundVideo.evaluate(video => getComputedStyle(video).borderRadius)).toBe('50%');
  // Simulate a decoder rejecting the compatible version; the original is loaded
  // automatically and must still report a genuine playback as viewed once.
  await roundVideo.evaluate(video => video.dispatchEvent(new Event('error')));
  await expect.poll(() => videoDownloads).toBe(2);
  await expect.poll(() => roundVideo.evaluate(video => video.readyState)).toBeGreaterThanOrEqual(1);
  await roundVideo.evaluate(async video => {
    video.muted = true;
    await video.play();
  });
  await expect.poll(() => roundVideo.evaluate(video => video.currentTime)).toBeGreaterThan(0);
  await expect.poll(() => marks, { timeout: 5000 }).toBe(1);
  await expect(page.getByLabel('Не просмотрено', { exact: true })).toHaveCount(0);
  await roundVideo.evaluate(video => video.pause());
  await roundVideo.evaluate(video => video.dispatchEvent(new Event('error')));
  await expect(page.getByRole('alert')).toContainText('Не удалось воспроизвести видео');
  await expect(page.getByRole('link', { name: 'Скачать видеосообщение' })).toBeVisible();

  await page.getByRole('button', { name: 'Загрузить clip.mp4' }).click();
  const ordinaryVideo = page.locator('video.penx-inline-video');
  await expect(ordinaryVideo).toBeVisible();
  await expect(ordinaryVideo).toHaveAttribute('controls', '');
  await expect(ordinaryVideo).toHaveAttribute('playsinline', '');
  expect(await ordinaryVideo.evaluate(video => getComputedStyle(video).borderRadius)).not.toBe('50%');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Загрузить видеосообщение' })).toBeVisible();
  await expect(page.getByLabel('Не просмотрено', { exact: true })).toHaveCount(0);
};

const voicePlaybackStatus = async ({ page }) => {
  const sampleRate = 8000;
  const samples = sampleRate * 2;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40);
  let viewed = false;
  let marks = 0;
  let downloads = 0;
  const messages = [{ id: 1, chatId: 7, sender: peer, text: '', createdAt: '2026-11-21T12:00:00Z',
    attachments: [{ id: 20, fileName: 'voice-message.wav', contentType: 'audio/wav', fileSize: wav.length,
      attachmentType: 'AUDIO', mediaDurationSeconds: 2, url: '/api/chats/files/voice.enc' }] }];
  await openChat(page, { messages, onFile: async () => {
    downloads += 1;
    return downloads <= 2 ? { status: 503 } : { body: wav, contentType: 'audio/wav' };
  }, onStatus: route => {
    if (route.request().method() === 'PUT') { viewed = true; marks += 1; return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: { 1: { mediaViewed: viewed, mediaViewedByRecipient: false } } });
  } });
  await expect(page.getByLabel('Не прослушано', { exact: true })).toBeVisible();
  expect(downloads).toBe(0);
  await page.getByRole('button', { name: 'Загрузить голосовое' }).click();
  await expect(page.getByRole('button', { name: 'Повторить загрузку голосового' })).toBeVisible();
  expect(marks).toBe(0);
  await page.getByRole('button', { name: 'Повторить загрузку голосового' }).click();
  await expect(page.getByRole('button', { name: 'Воспроизвести', exact: true })).toBeVisible();
  expect(marks).toBe(0);
  await page.getByRole('button', { name: 'Воспроизвести', exact: true }).click();
  await expect.poll(() => marks, { timeout: 5000 }).toBe(1);
  await expect(page.getByLabel('Не прослушано', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Загрузить голосовое' })).toBeVisible();
  await expect(page.getByLabel('Не прослушано', { exact: true })).toHaveCount(0);
};

const scenarios = [
  ['selected photos, videos, and files remain a removable local draft until explicitly sent', selectedFilesDraft],
  ['canceling reply before sending a selected file removes reply metadata from the upload', canceledReplyDraft],
  ['partial attachment failure keeps only failed files retryable and preserves reply and text drafts', partialUploadRetry],
  ['images stay compact inline and open their original in a full-screen viewer', imageOriginalViewer],
  ['videos play inline, round recordings are circular, and decode errors offer a download', videoPlaybackAndFallback],
  ['voice downloads only on request and listening persists after a playback and reload', voicePlaybackStatus],
];

const browserContexts = [
  { name: 'Desktop Chrome' },
  ...['iPhone 13', 'Pixel 7'].map(name => {
    const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices[name];
    return { name, options: { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } };
  }),
];

for (const browserContext of browserContexts) {
  test.describe(browserContext.name, () => {
    if (browserContext.options) test.use(browserContext.options);
    for (const [name, scenario] of scenarios) test(name, scenario);
  });
}
