import { devices, expect, test } from '@playwright/test';

const owner = { id: 1, username: 'Recording Owner', publicId: 'recording_owner' };
const peer = { id: 2, username: 'Recording Peer', publicId: 'recording_peer' };
const chat = { chatId: 7, otherUser: peer, unreadCount: 0 };

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

async function openChat(page, context, baseURL) {
  await context.grantPermissions(['camera', 'microphone'], { origin: new URL(baseURL).origin });
  await page.addInitScript(user => {
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('authToken', 'synthetic-recording-session');

    // Use real MediaRecorder and synthetic audio. Distinct canvas-backed video
    // tracks make it possible to verify that both camera segments survive.
    const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.recordingFixture = { requests: [], streams: [], canvases: [], switchEvents: [] };
    document.addEventListener('click', event => {
      if (event.target.closest?.('button[aria-label="Переключить камеру"]')) {
        window.recordingFixture.switchEvents.push({
          recorderState: window.recordingFixture.recorder?.state,
          trackStates: window.recordingFixture.streams.flatMap(stream => stream.getTracks()).map(track => track.readyState),
        });
      }
    }, true);
    const NativeMediaRecorder = window.MediaRecorder;
    window.MediaRecorder = class extends NativeMediaRecorder {
      constructor(...args) {
        super(...args);
        window.recordingFixture.recorder = this;
      }
    };
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = new MediaStream();
      if (constraints.audio) {
        const audio = await getUserMedia({ audio: constraints.audio });
        audio.getAudioTracks().forEach(track => stream.addTrack(track));
      }
      if (constraints.video) {
        const cameraIndex = window.recordingFixture.requests.length;
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 240;
        const ctx = canvas.getContext('2d');
        const paint = () => {
          ctx.fillStyle = cameraIndex % 2 === 0 ? '#e00000' : '#00d000';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        };
        paint();
        window.setInterval(paint, 75);
        const cameraStream = canvas.captureStream(15);
        stream.addTrack(cameraStream.getVideoTracks()[0]);
        window.recordingFixture.requests.push(constraints.video);
        window.recordingFixture.canvases.push(canvas);
      }
      window.recordingFixture.streams.push(stream);
      return stream;
    };
  }, owner);

  const uploads = [];
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/chats/7/attachments') {
      uploads.push(request.postDataBuffer());
      return route.fulfill({ json: { id: 30 + uploads.length, chatId: 7, sender: owner, attachments: [] } });
    }
    let data = {};
    if (path === '/api/chats/user/1') data = [chat];
    else if (path === '/api/chats/7') data = chat;
    else if (path === '/api/chats/7/messages/page') data = {
      items: [], hasMore: false, nextBefore: null, historyRevision: 1,
      clearedThroughMessageId: 0, recipientReadThrough: 0,
    };
    else if (path === '/api/chats/7/messages') data = [];
    else if (path === '/api/users/1/profile') data = owner;
    else if (path === '/api/users/2/public-profile') data = peer;
    else if (path === '/api/presence/batch') data = { 2: true };
    return route.fulfill({ json: data });
  });
  await page.goto('/chats/7');
  await expect(page.getByRole('button', { name: 'Записать видеокружок', exact: true })).toBeVisible();
  return uploads;
}

async function allCameraAndMicTracksStopped(page) {
  return page.evaluate(() => {
    const streams = window.recordingFixture.streams;
    return streams.length > 0 && streams.every(stream => stream.getTracks().every(track => track.readyState === 'ended'));
  });
}

async function middlePixel(video) {
  return video.evaluate(element => {
    const canvas = document.createElement('canvas');
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(element, 0, 0);
    return [...ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data].slice(0, 3);
  });
}

async function expectCameraColor(video, color) {
  await expect.poll(async () => {
    const [red, green] = await middlePixel(video);
    return color === 'red' ? red > green + 60 : green > red + 60;
  }, { timeout: 6000 }).toBe(true);
}

for (const deviceName of ['iPhone 13', 'Pixel 7']) {
  test.describe(deviceName, () => {
    const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices[deviceName];
    test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });

    test('recording is a full-screen circular camera and cancel releases its tracks', async ({ page, context, baseURL }, testInfo) => {
      const uploads = await openChat(page, context, baseURL);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const composer = page.getByRole('textbox', { name: 'Сообщение' });
      await composer.fill('Synthetic unsent text');
      await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();

      const modal = page.getByRole('dialog', { name: 'Запись видеокружочка', exact: true });
      await expect(modal).toBeVisible();
      const box = await modal.boundingBox();
      expect(box.x).toBeLessThanOrEqual(1);
      expect(box.y).toBeLessThanOrEqual(1);
      expect(box.width).toBeGreaterThanOrEqual(viewport.width - 2);
      expect(box.height).toBeGreaterThanOrEqual(viewport.height - 2);
      const video = modal.getByLabel('Камера', { exact: true });
      await expect.poll(() => video.evaluate(element => element.readyState)).toBeGreaterThanOrEqual(2);
      const circle = await video.boundingBox();
      expect(Math.abs(circle.width - circle.height)).toBeLessThan(1);
      expect(circle.width).toBeGreaterThan(viewport.width * 0.7);
      expect(await video.evaluate(element => getComputedStyle(element).objectFit)).toBe('cover');
      expect(await video.evaluate(element => getComputedStyle(element).borderRadius)).toBe('50%');
      for (const name of ['Отменить запись', 'Остановить запись', 'Переключить камеру']) {
        const control = modal.getByRole('button', { name, exact: true });
        await expect(control).toBeVisible();
        const bounds = await control.boundingBox();
        expect(bounds.width).toBeGreaterThanOrEqual(44);
        expect(bounds.height).toBeGreaterThanOrEqual(44);
      }
      await expect(modal.getByLabel('Длительность записи')).toHaveText(/00:0[1-9]/, { timeout: 3500 });
      await page.screenshot({ path: testInfo.outputPath('fullscreen-live.png') });
      expect(uploads).toHaveLength(0);
      await modal.getByRole('button', { name: 'Отменить запись', exact: true }).tap();
      await expect(modal).toHaveCount(0);
      await expect.poll(() => allCameraAndMicTracksStopped(page)).toBe(true);
      await expect(composer).toHaveValue('Synthetic unsent text');
      expect(uploads).toHaveLength(0);
      expect(errors).toEqual([]);
    });

    test('switch retains both recorded cameras, preview and retry do not send; send returns to chat', async ({ page, context, baseURL }) => {
      test.setTimeout(60000);
      const uploads = await openChat(page, context, baseURL);
      await page.evaluate(() => {
        const acquire = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async constraints => {
          const stream = await acquire(constraints);
          if (constraints.audio) {
            // A known tone proves that the recording contains audio, not just an audio track.
            const audio = new AudioContext();
            const oscillator = audio.createOscillator();
            const destination = audio.createMediaStreamDestination();
            oscillator.frequency.value = 440;
            oscillator.connect(destination);
            oscillator.start();
            await audio.resume();
            stream.getAudioTracks().forEach(track => { stream.removeTrack(track); track.stop(); });
            stream.addTrack(destination.stream.getAudioTracks()[0]);
            window.recordingFixture.audioGenerator = audio;
          }
          return stream;
        };
      });
      await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();
      const modal = page.getByRole('dialog', { name: 'Запись видеокружочка', exact: true });
      const live = modal.getByLabel('Камера', { exact: true });
      await expect.poll(() => live.evaluate(element => element.readyState)).toBeGreaterThanOrEqual(2);
      await expectCameraColor(live, 'red');
      expect(await page.evaluate(() => window.recordingFixture.recorder.stream.getAudioTracks().length)).toBe(1);
      await expect(modal.getByLabel('Длительность записи')).toHaveText(/00:0[1-9]/, { timeout: 3500 });
      await page.waitForTimeout(650);
      await modal.getByRole('button', { name: 'Переключить камеру', exact: true }).tap();
      try {
        await expect.poll(() => page.evaluate(() => window.recordingFixture.requests.length)).toBe(2);
      } catch (error) {
        const diagnostic = await page.evaluate(() => ({
          switchEvents: window.recordingFixture.switchEvents,
          recorderState: window.recordingFixture.recorder?.state,
        }));
        throw new Error(`Camera switch did not open a new stream: ${JSON.stringify(diagnostic)}`, { cause: error });
      }
      await expectCameraColor(live, 'green');
      // An old camera's delayed ended event must not stop the new camera.
      await page.evaluate(() => window.recordingFixture.streams[0].getVideoTracks()[0].dispatchEvent(new Event('ended')));
      expect(await page.evaluate(() => window.recordingFixture.recorder.state)).toBe('recording');
      await expect.poll(() => page.evaluate(() => window.recordingFixture.streams.flatMap(stream => stream.getVideoTracks()).filter(track => track.readyState === 'live').length)).toBe(1);
      await page.waitForTimeout(1600);
      await modal.getByRole('button', { name: 'Остановить запись', exact: true }).tap();
      const preview = modal.getByLabel('Предпросмотр записи', { exact: true });
      await expect(preview).toBeVisible();
      await expect.poll(() => allCameraAndMicTracksStopped(page)).toBe(true);
      expect(uploads).toHaveLength(0);

      // Playback, rather than blob size or UI time, demonstrates the actual
      // contents before and after the switch are one playable video.
      await preview.evaluate(async element => { element.muted = true; await element.play(); });
      await expect.poll(() => preview.evaluate(element => element.currentTime), { timeout: 5000 }).toBeGreaterThan(0.3);
      await preview.evaluate(element => { window.recordingFixture.previewStream = element.captureStream(); });
      await expect.poll(() => page.evaluate(() => window.recordingFixture.previewStream.getAudioTracks().length)).toBe(1);
      await preview.evaluate(async () => {
        const context = new AudioContext();
        const source = context.createMediaStreamSource(window.recordingFixture.previewStream);
        const analyser = context.createAnalyser();
        const silent = context.createGain();
        silent.gain.value = 0;
        source.connect(analyser).connect(silent).connect(context.destination);
        await context.resume();
        window.recordingFixture.audioProbe = analyser;
      });
      const audioLevel = () => page.evaluate(() => {
        const analyser = window.recordingFixture.audioProbe;
        const samples = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(samples);
        return Math.max(...samples.map(Math.abs));
      });
      await expect.poll(audioLevel, { timeout: 1500 }).toBeGreaterThan(0.02);
      await expectCameraColor(preview, 'red');
      await expect.poll(() => preview.evaluate(element => element.currentTime), { timeout: 6000 }).toBeGreaterThan(2.2);
      await expect.poll(audioLevel, { timeout: 1500 }).toBeGreaterThan(0.02);
      await expectCameraColor(preview, 'green');

      await modal.getByRole('button', { name: 'Записать заново', exact: true }).tap();
      await expect.poll(() => page.evaluate(() => window.recordingFixture.requests.length)).toBe(3);
      await expect.poll(() => live.evaluate(element => element.readyState)).toBeGreaterThanOrEqual(2);
      expect(uploads).toHaveLength(0);
      await page.waitForTimeout(1200);
      await modal.getByRole('button', { name: 'Остановить запись', exact: true }).tap();
      await expect(preview).toBeVisible();
      expect(uploads).toHaveLength(0);
      await modal.getByRole('button', { name: 'Отправить запись', exact: true }).tap();
      await expect.poll(() => uploads.length).toBe(1);
      expect(uploads[0].toString('latin1')).toContain('filename="round-video.');
      await expect(modal).toHaveCount(0);
      await expect(page.getByRole('textbox', { name: 'Сообщение' })).toBeVisible();
      await expect.poll(() => allCameraAndMicTracksStopped(page)).toBe(true);
    });

    test('backgrounding stops the recording without sending and keeps a preview', async ({ page, context, baseURL }) => {
      const uploads = await openChat(page, context, baseURL);
      await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();
      const modal = page.getByRole('dialog', { name: 'Запись видеокружочка', exact: true });
      await expect(modal.getByLabel('Длительность записи')).toHaveText(/00:0[1-9]/, { timeout: 3500 });
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect.poll(() => allCameraAndMicTracksStopped(page)).toBe(true);
      await expect(modal.getByLabel('Предпросмотр записи', { exact: true })).toBeVisible();
      expect(uploads).toHaveLength(0);
      await modal.getByRole('button', { name: 'Отменить запись', exact: true }).tap();
      await expect(modal).toHaveCount(0);
    });

    test('denied camera permission shows an error without creating or sending a recording', async ({ page, context, baseURL }) => {
      const uploads = await openChat(page, context, baseURL);
      await page.evaluate(() => {
        navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Synthetic permission denied', 'NotAllowedError'); };
      });
      await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();
      await expect(page.getByRole('alert')).toContainText('Нет доступа к камере или микрофону');
      await expect(page.getByRole('dialog', { name: 'Запись видеокружочка', exact: true })).toHaveCount(0);
      expect(uploads).toHaveLength(0);
      expect(await page.evaluate(() => window.recordingFixture.streams.length)).toBe(0);
    });

    test('cancel before delayed permission resolves stops the late stream without sending', async ({ page, context, baseURL }) => {
      const uploads = await openChat(page, context, baseURL);
      await page.evaluate(() => {
        const openCamera = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async constraints => {
          const stream = await openCamera(constraints);
          await new Promise(resolve => { window.recordingFixture.releasePermission = resolve; });
          return stream;
        };
      });
      await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();
      const modal = page.getByRole('dialog', { name: 'Запись видеокружочка', exact: true });
      await expect(modal).toBeVisible();
      await expect.poll(() => page.evaluate(() => typeof window.recordingFixture.releasePermission)).toBe('function');
      await modal.getByRole('button', { name: 'Отменить запись', exact: true }).tap();
      await expect(modal).toHaveCount(0);
      await page.evaluate(() => window.recordingFixture.releasePermission());
      await expect.poll(() => allCameraAndMicTracksStopped(page)).toBe(true);
      await expect(modal).toHaveCount(0);
      expect(uploads).toHaveLength(0);
    });

    test('failed camera switch restores the original camera and preserves the recording', async ({ page, context, baseURL }) => {
      test.setTimeout(45000);
      const uploads = await openChat(page, context, baseURL);
      await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();
      const modal = page.getByRole('dialog', { name: 'Запись видеокружочка', exact: true });
      const live = modal.getByLabel('Камера', { exact: true });
      await expect.poll(() => live.evaluate(element => element.readyState)).toBeGreaterThanOrEqual(2);
      await expectCameraColor(live, 'red');
      await expect(modal.getByLabel('Длительность записи')).toHaveText(/00:0[1-9]/, { timeout: 3500 });
      await page.evaluate(() => {
        const openCamera = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        let rejectNextSwitch = true;
        navigator.mediaDevices.getUserMedia = async constraints => {
          if (rejectNextSwitch && constraints.video && !constraints.audio) {
            rejectNextSwitch = false;
            throw new DOMException('Synthetic camera unavailable', 'NotFoundError');
          }
          return openCamera(constraints);
        };
      });
      await modal.getByRole('button', { name: 'Переключить камеру', exact: true }).tap();
      await expect(modal.getByRole('alert')).toContainText('Не удалось переключить камеру');
      await expect.poll(() => page.evaluate(() => window.recordingFixture.requests.length)).toBe(2);
      expect(await page.evaluate(() => window.recordingFixture.requests[1].facingMode.exact)).toBe('user');
      await expectCameraColor(live, 'green');
      await page.waitForTimeout(1200);
      await modal.getByRole('button', { name: 'Остановить запись', exact: true }).tap();
      const preview = modal.getByLabel('Предпросмотр записи', { exact: true });
      await expect(preview).toBeVisible();
      await expect.poll(() => allCameraAndMicTracksStopped(page)).toBe(true);
      await preview.evaluate(async element => { element.muted = true; await element.play(); });
      await expect.poll(() => preview.evaluate(element => element.currentTime), { timeout: 5000 }).toBeGreaterThan(0.3);
      await expectCameraColor(preview, 'red');
      await expect.poll(() => preview.evaluate(element => element.currentTime), { timeout: 6000 }).toBeGreaterThan(1.7);
      await expectCameraColor(preview, 'green');
      expect(uploads).toHaveLength(0);
    });

    for (const failure of ['constructor', 'start']) {
      test(`recorder ${failure} failure for canvas falls back to the original camera`, async ({ page, context, baseURL }) => {
        const uploads = await openChat(page, context, baseURL);
        await page.evaluate(failureMode => {
          const NativeRecorder = window.MediaRecorder;
          const isCamera = stream => window.recordingFixture.streams.some(item => item.getVideoTracks().includes(stream.getVideoTracks()[0]));
          window.MediaRecorder = class extends NativeRecorder {
            constructor(stream, options) {
              if (failureMode === 'constructor' && !isCamera(stream)) throw new DOMException('Canvas unsupported', 'NotSupportedError');
              super(stream, options);
              this.rejectCanvas = !isCamera(stream);
            }
            start(...args) {
              if (failureMode === 'start' && this.rejectCanvas) throw new DOMException('Canvas unsupported', 'NotSupportedError');
              return super.start(...args);
            }
          };
        }, failure);
        await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();
        const modal = page.getByRole('dialog', { name: 'Запись видеокружочка', exact: true });
        await expect.poll(() => modal.getByLabel('Камера', { exact: true }).evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
        await expect(modal.getByRole('button', { name: 'Переключить камеру' })).toHaveCount(0);
        await expect(modal.getByLabel('Длительность записи')).toHaveText(/00:0[1-9]/, { timeout: 3500 });
        await modal.getByRole('button', { name: 'Остановить запись', exact: true }).tap();
        const preview = modal.getByLabel('Предпросмотр записи', { exact: true });
        await expect(preview).toBeVisible();
        await preview.evaluate(async video => { video.muted = true; await video.play(); });
        await expect.poll(() => preview.evaluate(video => video.currentTime)).toBeGreaterThan(0.1);
        await expectCameraColor(preview, 'red');
        await expect.poll(() => allCameraAndMicTracksStopped(page)).toBe(true);
        expect(uploads).toHaveLength(0);
      });
    }

    test('recorder error saves the playable portion and releases devices', async ({ page, context, baseURL }) => {
      const uploads = await openChat(page, context, baseURL);
      await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();
      const modal = page.getByRole('dialog', { name: 'Запись видеокружочка', exact: true });
      const live = modal.getByLabel('Камера', { exact: true });
      await expect.poll(() => live.evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
      await expect(modal.getByLabel('Длительность записи')).toHaveText(/00:0[1-9]/, { timeout: 3500 });
      await page.evaluate(() => window.recordingFixture.recorder.dispatchEvent(new Event('error')));
      const preview = modal.getByLabel('Предпросмотр записи', { exact: true });
      await expect(preview).toBeVisible();
      await expect(modal.getByRole('alert')).toContainText('Запись прервана');
      await preview.evaluate(async video => { video.muted = true; await video.play(); });
      await expect.poll(() => preview.evaluate(video => video.currentTime)).toBeGreaterThan(0.1);
      await expectCameraColor(preview, 'red');
      await expect.poll(() => allCameraAndMicTracksStopped(page)).toBe(true);
      expect(uploads).toHaveLength(0);
    });

    test('camera with the wrong facing is rejected and the original is restored', async ({ page, context, baseURL }) => {
      const uploads = await openChat(page, context, baseURL);
      await page.getByRole('button', { name: 'Записать видеокружок', exact: true }).tap();
      const modal = page.getByRole('dialog', { name: 'Запись видеокружочка', exact: true });
      const live = modal.getByLabel('Камера', { exact: true });
      await expect.poll(() => live.evaluate(video => video.readyState)).toBeGreaterThanOrEqual(2);
      await page.evaluate(() => {
        const openCamera = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async constraints => {
          const stream = await openCamera(constraints);
          if (constraints.video?.facingMode?.exact === 'environment') {
            const track = stream.getVideoTracks()[0];
            const settings = track.getSettings.bind(track);
            track.getSettings = () => ({ ...settings(), facingMode: 'user' });
          }
          return stream;
        };
      });
      await modal.getByRole('button', { name: 'Переключить камеру', exact: true }).tap();
      await expect(modal.getByRole('alert')).toContainText('Не удалось переключить камеру');
      await expect.poll(() => page.evaluate(() => window.recordingFixture.requests.length)).toBe(3);
      expect(await page.evaluate(() => window.recordingFixture.streams[1].getVideoTracks()[0].readyState)).toBe('ended');
      await expectCameraColor(live, 'red');
      expect(await page.evaluate(() => window.recordingFixture.recorder.state)).toBe('recording');
      await modal.getByRole('button', { name: 'Отменить запись', exact: true }).tap();
      await expect.poll(() => allCameraAndMicTracksStopped(page)).toBe(true);
      expect(uploads).toHaveLength(0);
    });
  });
}
