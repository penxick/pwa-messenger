export function needsRoundVideoFlip(fileName) {
  return /^round-video\.flip\./i.test(fileName || '');
}

export function captureRoundPoster(video, { mirror = false } = {}) {
  const width = video?.videoWidth || video?.width;
  const height = video?.videoHeight || video?.height;
  if (!width || !height) return Promise.resolve(null);
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  const side = Math.min(width, height);
  try {
    if (mirror) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, (width - side) / 2, (height - side) / 2, side, side, 0, 0, 320, 320);
    return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
  } catch {
    return Promise.resolve(null);
  }
}

// Capture a small JPEG from the recorded file. Failure leaves a usable placeholder.
export async function createRoundPoster(file, { at } = {}) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    return await new Promise(resolve => {
      let settled = false;
      let seekTimer;
      const finish = result => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(seekTimer);
        resolve(result);
      };
      const timer = setTimeout(() => finish(null), 5000);
      video.onerror = () => finish(null);
      video.onloadeddata = () => {
        video.onloadeddata = null;
        const capture = () => {
          if (settled) return;
          clearTimeout(seekTimer);
          video.onseeked = null;
          captureRoundPoster(video, { mirror: needsRoundVideoFlip(file.name) }).then(finish, () => finish(null));
        };
        const desired = Number.isFinite(at) && at >= 0 ? at : 0.4;
        const target = Number.isFinite(video.duration) && video.duration > 0
          ? Math.min(desired, Math.max(0, video.duration - 0.05)) : desired;
        video.onseeked = capture;
        seekTimer = setTimeout(capture, 1200);
        try { video.currentTime = target; }
        catch { capture(); }
      };
      video.src = url;
      video.load();
    });
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
