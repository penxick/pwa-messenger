import { devices, expect, test } from '@playwright/test';

const owner = { id: 1, username: 'Orientation Owner', publicId: 'orientation_owner' };
const peer = { id: 2, username: 'Orientation Peer', publicId: 'orientation_peer' };
const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

function multipartBytes(request, field) {
  const body = request.postDataBuffer();
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(request.headers()['content-type'] || '');
  expect(boundary).toBeTruthy();
  const marker = body.indexOf(Buffer.from(`name="${field}"; filename="`));
  expect(marker, `multipart ${field}`).toBeGreaterThanOrEqual(0);
  const start = body.indexOf(Buffer.from('\r\n\r\n'), marker) + 4;
  const end = body.indexOf(Buffer.from(`\r\n--${boundary[1] || boundary[2]}`), start);
  expect(end).toBeGreaterThan(start);
  return body.subarray(start, end);
}

async function openChat(page, context, baseURL, { noCanvasCapture = false } = {}) {
  await context.grantPermissions(['camera', 'microphone'], { origin: new URL(baseURL).origin });
  await page.addInitScript(({ user, failCanvas }) => {
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('authToken', 'synthetic-orientation-session');
    const acquire = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const canvasCapture = HTMLCanvasElement.prototype.captureStream;
    if (failCanvas) {
      HTMLCanvasElement.prototype.captureStream = function (...args) {
        if (this.width === 480 && this.height === 480) throw new DOMException('Synthetic unsupported canvas recording', 'NotSupportedError');
        return canvasCapture.apply(this, args);
      };
    }
    window.orientationFixture = { requests: [], streams: [], canvases: [] };
    const NativeRecorder = window.MediaRecorder;
    window.MediaRecorder = class extends NativeRecorder {
      constructor(...args) {
        super(...args);
        window.orientationFixture.recorder = this;
      }
    };
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = new MediaStream();
      if (constraints.audio) {
        const audio = await acquire({ audio: constraints.audio });
        audio.getAudioTracks().forEach(track => stream.addTrack(track));
      }
      if (constraints.video) {
        const facing = constraints.video.facingMode?.exact || constraints.video.facingMode?.ideal || 'user';
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 240;
        const paint = () => {
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = facing === 'environment' ? '#00d040' : '#ef1000';
          ctx.fillRect(0, 0, 160, 240);
          ctx.fillStyle = facing === 'environment' ? '#f0df00' : '#1040f0';
          ctx.fillRect(160, 0, 160, 240);
        };
        paint();
        window.setInterval(paint, 75);
        const track = canvasCapture.call(canvas, 15).getVideoTracks()[0];
        const settings = track.getSettings.bind(track);
        track.getSettings = () => ({ ...settings(), facingMode: facing });
        stream.addTrack(track);
        window.orientationFixture.requests.push(facing);
        window.orientationFixture.canvases.push(canvas);
      }
      window.orientationFixture.streams.push(stream);
      return stream;
    };
  }, { user: owner, failCanvas: noCanvasCapture });

  const uploads = [];
  const historyItems = [];
  let stored = null;
  let oldStored = null;
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/chats/7/attachments' && request.method() === 'POST') {
      const video = multipartBytes(request, 'file');
      const poster = multipartBytes(request, 'poster');
      const requestBody = request.postDataBuffer();
      const fileHeader = requestBody.indexOf(Buffer.from('name="file"; filename="'));
      const headerEnd = requestBody.indexOf(Buffer.from('\r\n\r\n'), fileHeader);
      const fileName = /filename="([^"]+)"/.exec(requestBody.subarray(fileHeader, headerEnd).toString('latin1'))?.[1];
      expect(fileName).toMatch(/^round-video\..+$/);
      let release;
      const released = new Promise(resolve => { release = resolve; });
      const item = { video, poster, release };
      uploads.push(item);
      try {
        await released;
        stored = item;
        await route.fulfill({ json: {
          id: 40, chatId: 7, sender: owner, text: null, createdAt: '2026-11-23T00:00:00Z',
          attachments: [{ id: 140, fileName, contentType: 'video/webm',
            attachmentType: 'VIDEO', fileSize: video.length, mediaDurationSeconds: 1,
            url: '/api/chats/files/orientation.enc', posterUrl: '/api/chats/files/orientation.enc?poster=true' }],
        } });
      } catch { /* A test failure may close the page while this request is held. */ }
      return;
    }
    if (path === '/api/chats/files/orientation.enc' && stored) {
      const isPoster = url.searchParams.get('poster') === 'true';
      return route.fulfill({ body: isPoster ? stored.poster : stored.video, contentType: isPoster ? 'image/jpeg' : 'video/webm' });
    }
    if (path === '/api/chats/files/orientation-old.enc' && oldStored) {
      const isPoster = url.searchParams.get('poster') === 'true';
      return route.fulfill({ body: isPoster ? oldStored.poster : oldStored.video, contentType: isPoster ? 'image/jpeg' : 'video/webm' });
    }
    let data = {};
    if (path === '/api/chats/user/1') data = [chat];
    else if (path === '/api/chats/7') data = chat;
    else if (path === '/api/chats/7/messages/page') data = {
      items: historyItems, hasMore: false, nextBefore: null, historyRevision: 1,
      clearedThroughMessageId: 0, recipientReadThrough: 0,
    };
    else if (path === '/api/users/1/profile') data = owner;
    else if (path === '/api/users/2/public-profile') data = peer;
    else if (path === '/api/presence/batch') data = { 2: true };
    return route.fulfill({ json: data });
  });
  await page.goto('/chats/7');
  await expect(page.getByRole('button', { name: 'Записать видеокружок', exact: true })).toBeVisible();
  return { uploads, historyItems, setOld: value => { oldStored = value; } };
}

async function pixelPairFromRawVideo(video) {
  return video.evaluate(element => {
    const canvas = document.createElement('canvas');
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(element, 0, 0);
    const sample = x => [...ctx.getImageData(Math.floor(canvas.width * x), Math.floor(canvas.height / 2), 1, 1).data].slice(0, 3);
    return [sample(0.25), sample(0.75)];
  });
}

async function pixelPairFromScreenshot(locator) {
  const bytes = await locator.screenshot({ animations: 'disabled' });
  return locator.page().evaluate(async base64 => {
    const img = new Image();
    img.src = `data:image/png;base64,${base64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const sample = x => [...ctx.getImageData(Math.floor(canvas.width * x), Math.floor(canvas.height / 2), 1, 1).data].slice(0, 3);
    return [sample(0.25), sample(0.75)];
  }, bytes.toString('base64'));
}

async function pixelPairFromJpeg(page, bytes) {
  return page.evaluate(async base64 => {
    const img = new Image();
    img.src = `data:image/jpeg;base64,${base64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const sample = x => [...ctx.getImageData(Math.floor(canvas.width * x), Math.floor(canvas.height / 2), 1, 1).data].slice(0, 3);
    return [sample(0.25), sample(0.75)];
  }, bytes.toString('base64'));
}

function colorName([red, green, blue]) {
  if (red > 150 && green > 130 && blue < 100) return 'yellow';
  if (red > 150 && green < 100 && blue < 100) return 'red';
  if (green > 140 && red < 100 && blue < 130) return 'green';
  if (blue > 150 && red < 100) return 'blue';
  return `other(${red},${green},${blue})`;
}

async function expectPair(sample, left, right) {
  await expect.poll(async () => (await sample()).map(colorName), { timeout: 6000 }).toEqual([left, right]);
}

async function recordStart(page) {
  await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();
  const modal = page.getByRole('dialog', { name: 'Запись видеокружочка', exact: true });
  const live = modal.getByLabel('Камера', { exact: true });
  await expect.poll(() => live.evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
  return { modal, live };
}

async function finishAndPlay(modal) {
  await modal.getByRole('button', { name: 'Остановить запись', exact: true }).tap();
  const preview = modal.getByLabel('Предпросмотр записи', { exact: true });
  await expect(preview).toBeVisible();
  const file = Buffer.from(await preview.evaluate(async video => {
    const data = await (await fetch(video.src)).arrayBuffer();
    video.controls = false;
    video.muted = true;
    await video.play();
    return [...new Uint8Array(data)];
  }));
  await expect.poll(() => preview.evaluate(video => video.currentTime), { timeout: 5000 }).toBeGreaterThan(0.35);
  return { preview, file };
}

async function sendAndCheckPoster(page, modal, fixture, file, expectedLeft, expectedRight, videoLeft = expectedLeft, videoRight = expectedRight) {
  await modal.getByRole('button', { name: 'Отправить запись', exact: true }).tap();
  await expect(modal).toHaveCount(0);
  const pending = page.locator('[data-pending-round]');
  await expect(pending).toBeVisible();
  await expect.poll(() => fixture.uploads.length).toBe(1);
  const upload = fixture.uploads[0];
  expect(upload.video.equals(file)).toBe(true);
  expect((await pixelPairFromJpeg(page, upload.poster)).map(colorName)).toEqual([expectedLeft, expectedRight]);
  const local = pending.locator('img, video').first();
  await expectPair(() => pixelPairFromScreenshot(local), expectedLeft, expectedRight);
  upload.release();
  await expect(pending).toHaveCount(0);
  const message = page.locator('[data-message-id="40"]');
  await expect(message).toBeVisible();
  const poster = message.locator('.penx-round-poster');
  await expect(poster).toBeVisible();
  await expectPair(() => pixelPairFromScreenshot(poster), expectedLeft, expectedRight);
  await message.getByRole('button', { name: 'Загрузить видеосообщение', exact: true }).tap();
  const video = message.locator('.penx-round-frame video');
  await expect.poll(() => video.evaluate(element => element.readyState)).toBeGreaterThanOrEqual(2);
  await video.evaluate(async element => { element.controls = false; element.muted = true; await element.play(); });
  await expect.poll(() => video.evaluate(element => element.currentTime)).toBeGreaterThan(0.3);
  await expectPair(() => pixelPairFromScreenshot(video), videoLeft, videoRight);
}

for (const deviceName of ['iPhone 13', 'Pixel 7']) {
  test.describe(deviceName, () => {
    const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices[deviceName];
    test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });

    test('front camera is reversed in live view, encoded video and sent poster', async ({ page, context, baseURL }) => {
      test.setTimeout(60000);
      const fixture = await openChat(page, context, baseURL);
      const { modal, live } = await recordStart(page);
      await expectPair(() => pixelPairFromScreenshot(live), 'blue', 'red');
      await expect(modal.getByLabel('Длительность записи')).toHaveText(/00:0[1-9]/, { timeout: 4000 });
      await page.waitForTimeout(600);
      const { preview, file } = await finishAndPlay(modal);
      await expectPair(() => pixelPairFromRawVideo(preview), 'blue', 'red');
      await expectPair(() => pixelPairFromScreenshot(preview), 'blue', 'red');
      await sendAndCheckPoster(page, modal, fixture, file, 'blue', 'red');
    });

    test('switching to back camera preserves its normal orientation in one playable recording', async ({ page, context, baseURL }) => {
      test.setTimeout(60000);
      const fixture = await openChat(page, context, baseURL);
      const { modal, live } = await recordStart(page);
      await expectPair(() => pixelPairFromScreenshot(live), 'blue', 'red');
      await expect(modal.getByLabel('Длительность записи')).toHaveText(/00:0[1-9]/, { timeout: 4000 });
      await page.waitForTimeout(600);
      await modal.getByRole('button', { name: 'Переключить камеру', exact: true }).tap();
      await expect.poll(() => page.evaluate(() => window.orientationFixture.requests)).toEqual(['user', 'environment']);
      await expectPair(() => pixelPairFromScreenshot(live), 'green', 'yellow');
      await page.waitForTimeout(1600);
      const { preview, file } = await finishAndPlay(modal);
      await expectPair(() => pixelPairFromRawVideo(preview), 'blue', 'red');
      await expect.poll(() => preview.evaluate(video => video.currentTime), { timeout: 6000 }).toBeGreaterThan(2.2);
      await expectPair(() => pixelPairFromRawVideo(preview), 'green', 'yellow');
      await sendAndCheckPoster(page, modal, fixture, file, 'green', 'yellow', 'blue', 'red');
    });

    test('fallback without canvas capture keeps preview and sent poster consistent', async ({ page, context, baseURL }) => {
      test.setTimeout(60000);
      const fixture = await openChat(page, context, baseURL, { noCanvasCapture: true });
      const { modal, live } = await recordStart(page);
      await expect(modal.getByRole('button', { name: 'Переключить камеру' })).toHaveCount(0);
      await expectPair(() => pixelPairFromScreenshot(live), 'blue', 'red');
      await expect(modal.getByLabel('Длительность записи')).toHaveText(/00:0[1-9]/, { timeout: 4000 });
      await page.waitForTimeout(600);
      const { preview, file } = await finishAndPlay(modal);
      await expectPair(() => pixelPairFromScreenshot(preview), 'blue', 'red');
      await sendAndCheckPoster(page, modal, fixture, file, 'blue', 'red');
    });

    for (const noCanvasCapture of [false, true]) {
      test(`poster from recorded file keeps orientation when live snapshot fails (canvas=${!noCanvasCapture})`, async ({ page, context, baseURL }) => {
        test.setTimeout(60000);
        const fixture = await openChat(page, context, baseURL, { noCanvasCapture });
        const { modal, live } = await recordStart(page);
        await expectPair(() => pixelPairFromScreenshot(live), 'blue', 'red');
        await expect(modal.getByLabel('Длительность записи')).toHaveText(/00:0[1-9]/, { timeout: 4000 });
        await page.waitForTimeout(600);
        await page.evaluate(() => {
          const original = HTMLCanvasElement.prototype.toBlob;
          let rejectSnapshot = true;
          HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
            if (rejectSnapshot && this.width === 320 && this.height === 320) {
              rejectSnapshot = false;
              callback(null);
              return;
            }
            return original.call(this, callback, ...args);
          };
        });
        const { file } = await finishAndPlay(modal);
        await sendAndCheckPoster(page, modal, fixture, file, 'blue', 'red');
      });
    }

    test('old round videos and ordinary videos retain their original orientation', async ({ page, context, baseURL }) => {
      test.setTimeout(60000);
      const fixture = await openChat(page, context, baseURL);
      const synthetic = await page.evaluate(async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 240;
        const ctx = canvas.getContext('2d');
        const paint = () => {
          ctx.fillStyle = '#ef1000'; ctx.fillRect(0, 0, 160, 240);
          ctx.fillStyle = '#1040f0'; ctx.fillRect(160, 0, 160, 240);
        };
        paint();
        const timer = setInterval(paint, 75);
        const stream = canvas.captureStream(15);
        const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
        const chunks = [];
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        const stopped = new Promise(resolve => { recorder.onstop = resolve; });
        recorder.start();
        await new Promise(resolve => setTimeout(resolve, 1300));
        recorder.stop();
        await stopped;
        clearInterval(timer);
        stream.getTracks().forEach(track => track.stop());
        const poster = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
        return {
          video: [...new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer())],
          poster: [...new Uint8Array(await poster.arrayBuffer())],
        };
      });
      fixture.setOld({ video: Buffer.from(synthetic.video), poster: Buffer.from(synthetic.poster) });
      const attachment = { contentType: 'video/webm', attachmentType: 'VIDEO', fileSize: synthetic.video.length,
        mediaDurationSeconds: 1, url: '/api/chats/files/orientation-old.enc' };
      fixture.historyItems.push({ id: 21, chatId: 7, sender: peer, text: null, createdAt: '2026-11-23T00:00:00Z',
        attachments: [{ ...attachment, id: 121, fileName: 'round-video.webm', posterUrl: '/api/chats/files/orientation-old.enc?poster=true' }] });
      fixture.historyItems.push({ id: 22, chatId: 7, sender: peer, text: null, createdAt: '2026-11-23T00:00:01Z',
        attachments: [{ ...attachment, id: 122, fileName: 'ordinary-video.webm' }] });
      await page.reload();
      const oldRound = page.locator('[data-message-id="21"]');
      const oldPoster = oldRound.locator('.penx-round-poster');
      await expect(oldPoster).toBeVisible();
      await expectPair(() => pixelPairFromScreenshot(oldPoster), 'red', 'blue');
      await oldRound.getByRole('button', { name: 'Загрузить видеосообщение', exact: true }).tap();
      const oldVideo = oldRound.locator('.penx-round-frame video');
      await expect.poll(() => oldVideo.evaluate(element => element.readyState)).toBeGreaterThanOrEqual(2);
      await oldVideo.evaluate(async element => { element.controls = false; element.muted = true; await element.play(); });
      await expect.poll(() => oldVideo.evaluate(element => element.currentTime)).toBeGreaterThan(0.25);
      await expectPair(() => pixelPairFromScreenshot(oldVideo), 'red', 'blue');
      const ordinary = page.locator('[data-message-id="22"]');
      await ordinary.getByRole('button', { name: 'Загрузить ordinary-video.webm', exact: true }).tap();
      const ordinaryVideo = ordinary.locator('video');
      await expect.poll(() => ordinaryVideo.evaluate(element => element.readyState)).toBeGreaterThanOrEqual(2);
      await ordinaryVideo.evaluate(async element => { element.controls = false; element.muted = true; await element.play(); });
      await expect.poll(() => ordinaryVideo.evaluate(element => element.currentTime)).toBeGreaterThan(0.25);
      await expectPair(() => pixelPairFromScreenshot(ordinaryVideo), 'red', 'blue');
    });
  });
}
