// Prefer interoperable containers when the browser can actually record them.
export function recordingMimeType(isVideo, recorder = globalThis.MediaRecorder) {
  const candidates = isVideo
    ? ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm']
    : ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
  return candidates.find(type => typeof recorder?.isTypeSupported === 'function' && recorder.isTypeSupported(type));
}
