export function captureRoundPoster(video) {
  if (!video?.videoWidth || !video?.videoHeight) return Promise.resolve(null);
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  const width = video.videoWidth;
  const height = video.videoHeight;
  const side = Math.min(width, height);
  try {
    ctx.drawImage(video, (width - side) / 2, (height - side) / 2, side, side, 0, 0, 320, 320);
    return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
  } catch {
    return Promise.resolve(null);
  }
}

// Capture a small JPEG from the recorded file. Failure leaves a usable placeholder.
export async function createRoundPoster(file) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    return await new Promise(resolve => {
      let settled = false;
      const finish = result => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      };
      const timer = setTimeout(() => finish(null), 5000);
      video.onerror = () => finish(null);
      video.onloadeddata = () => {
        captureRoundPoster(video).then(finish, () => finish(null));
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
