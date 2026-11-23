import { useEffect, useRef, useState } from 'react';
import './RoundVideoTrim.css';

const FRAME_COUNT = 8;
const MIN_SELECTION = 0.2;

function finiteDuration(value) {
  return Number.isFinite(value) && value > 0 && value < 86400 ? value : 0;
}

function clamp(value, min, max) {
  return Math.min(Math.max(Number.isFinite(value) ? value : min, min), max);
}

function timeLabel(value) {
  const seconds = Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function waitFor(video, eventName, signal, timeout = 1200) {
  return new Promise(resolve => {
    let done = false;
    const finish = result => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      video.removeEventListener(eventName, ready);
      video.removeEventListener('error', failed);
      signal.removeEventListener('abort', failed);
      resolve(result);
    };
    const ready = () => finish(true);
    const failed = () => finish(false);
    const timer = setTimeout(failed, timeout);
    video.addEventListener(eventName, ready, { once: true });
    video.addEventListener('error', failed, { once: true });
    signal.addEventListener('abort', failed, { once: true });
    if (signal.aborted) failed();
  });
}

async function seek(video, time, signal, timeout = 900) {
  if (signal.aborted) return false;
  if (video.readyState >= 2 && Math.abs(video.currentTime - time) < 0.005) return true;
  const done = waitFor(video, 'seeked', signal, timeout);
  try { video.currentTime = time; }
  catch { return false; }
  return done;
}

async function getDuration(video, fallback, signal) {
  let actual = finiteDuration(video.duration);
  if (!actual && video.seekable.length) {
    try { actual = finiteDuration(video.seekable.end(video.seekable.length - 1)); }
    catch { /* The browser may still be building its seekable range. */ }
  }
  if (!actual && video.duration === Infinity && !signal.aborted) {
    // MediaRecorder WebM often reports Infinity until a seek reaches its end.
    await seek(video, 1e10, signal, 1200);
    actual = finiteDuration(video.duration) || finiteDuration(video.currentTime);
  }
  return actual || finiteDuration(fallback);
}

function canvasBlob(canvas) {
  return new Promise(resolve => {
    try { canvas.toBlob(resolve, 'image/jpeg', 0.7); }
    catch { resolve(null); }
  });
}

/** A local, two-handle range selector. Times are expressed in seconds. */
export default function RoundVideoTrim({ src, duration, start, end, onChange, disabled = false,
  onDurationChange, currentTime, onSeek, mirror = false }) {
  const trackRef = useRef(null);
  const durationCallback = useRef(onDurationChange);
  const durationFallback = useRef(duration);
  const [frameSet, setFrameSet] = useState(null);
  const [measured, setMeasured] = useState(null);

  useEffect(() => { durationCallback.current = onDurationChange; }, [onDurationChange]);
  useEffect(() => { durationFallback.current = duration; }, [duration]);

  useEffect(() => {
    if (!src) return;
    const controller = new AbortController();
    const { signal } = controller;
    const video = document.createElement('video');
    const ownedUrls = new Set();
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    async function extract() {
      const metadata = waitFor(video, 'loadedmetadata', signal, 3500);
      video.src = src;
      video.load();
      if (!await metadata || signal.aborted) return;
      const total = await getDuration(video, durationFallback.current, signal);
      if (!total || signal.aborted) return;
      setMeasured({ src, duration: total });
      durationCallback.current?.(total);

      const canvas = document.createElement('canvas');
      canvas.width = 72;
      canvas.height = 56;
      const context = canvas.getContext('2d');
      if (!context) return;
      const frames = Array(FRAME_COUNT).fill(null);
      for (let index = 0; index < FRAME_COUNT && !signal.aborted; index += 1) {
        const time = Math.min(Math.max(0, total - 0.02), total * (index + 0.5) / FRAME_COUNT);
        if (!await seek(video, time, signal) || signal.aborted || video.readyState < 2) continue;
        const width = video.videoWidth;
        const height = video.videoHeight;
        if (!width || !height) continue;
        const cropWidth = Math.min(width, height * canvas.width / canvas.height);
        const cropHeight = Math.min(height, width * canvas.height / canvas.width);
        context.save();
        try {
          if (mirror) { context.translate(canvas.width, 0); context.scale(-1, 1); }
          context.drawImage(video, (width - cropWidth) / 2, (height - cropHeight) / 2, cropWidth, cropHeight,
            0, 0, canvas.width, canvas.height);
        } catch {
          context.restore();
          continue;
        }
        context.restore();
        const blob = await canvasBlob(canvas);
        if (!blob || signal.aborted) continue;
        const url = URL.createObjectURL(blob);
        ownedUrls.add(url);
        frames[index] = url;
        if (!signal.aborted) setFrameSet({ src, frames: [...frames] });
      }
    }

    void extract();
    return () => {
      controller.abort();
      video.pause();
      video.removeAttribute('src');
      video.load();
      for (const url of ownedUrls) URL.revokeObjectURL(url);
    };
  }, [src, mirror]);

  const total = measured?.src === src ? measured.duration : finiteDuration(duration);
  const minimum = Math.min(MIN_SELECTION, total);
  const safeStart = clamp(start, 0, Math.max(0, total - minimum));
  const safeEnd = clamp(end, safeStart + minimum, total);
  const startPercent = total ? safeStart / total * 100 : 0;
  const endPercent = total ? safeEnd / total * 100 : 100;
  const frames = frameSet?.src === src ? frameSet.frames : [];
  const showPosition = Number.isFinite(currentTime) && total > 0;
  const position = showPosition ? clamp(currentTime, 0, total) / total * 100 : 0;

  function setBoundary(which, value) {
    if (disabled || !total) return;
    const nextStart = which === 'start' ? clamp(value, 0, safeEnd - minimum) : safeStart;
    const nextEnd = which === 'end' ? clamp(value, safeStart + minimum, total) : safeEnd;
    const next = { start: Math.round(nextStart * 1000) / 1000, end: Math.round(nextEnd * 1000) / 1000 };
    onChange(next);
    onSeek?.(which === 'start' ? next.start : next.end);
  }

  function positionFromPointer(clientX) {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || !rect.width) return 0;
    return clamp((clientX - rect.left) / rect.width, 0, 1) * total;
  }

  function pointerDown(event, which) {
    if (disabled || !total || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setBoundary(which, positionFromPointer(event.clientX));
  }

  function pointerMove(event, which) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) setBoundary(which, positionFromPointer(event.clientX));
  }

  function keyDown(event, which) {
    const current = which === 'start' ? safeStart : safeEnd;
    const step = event.shiftKey ? 1 : 0.1;
    const moves = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -1, PageUp: 1 };
    if (Object.hasOwn(moves, event.key)) {
      event.preventDefault();
      setBoundary(which, current + moves[event.key]);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setBoundary(which, event.key === 'Home' ? 0 : total);
    }
  }

  return <section className="penx-video-trim" role="group" aria-label="Обрезка видеосообщения">
    <div className="penx-video-trim-shell">
      <div ref={trackRef} className="penx-video-trim-track" onPointerDown={event => {
        if (!disabled && total && onSeek) onSeek(clamp(positionFromPointer(event.clientX), safeStart, safeEnd));
      }}>
        <div className="penx-video-trim-frames" aria-hidden="true">
          {Array.from({ length: FRAME_COUNT }, (_, index) => <span key={index} className="penx-video-trim-frame">
            {frames[index] && <img src={frames[index]} alt="" draggable="false" />}
          </span>)}
        </div>
        <span className="penx-video-trim-shade" style={{ left: 0, width: `${startPercent}%` }} />
        <span className="penx-video-trim-shade" style={{ left: `${endPercent}%`, width: `${100 - endPercent}%` }} />
        <span className="penx-video-trim-selection" style={{ left: `${startPercent}%`, width: `${endPercent - startPercent}%` }} />
        {showPosition && <span className="penx-video-trim-playhead" style={{ left: `${position}%` }} />}
      </div>
      {['start', 'end'].map(which => {
        const isStart = which === 'start';
        const value = isStart ? safeStart : safeEnd;
        const percentage = isStart ? startPercent : endPercent;
        return <button key={which} type="button" role="slider"
          className={`penx-video-trim-handle penx-video-trim-handle--${which}`}
          style={{ left: `calc(22px + (100% - 44px) * ${percentage / 100})` }}
          aria-label={isStart ? 'Начало обрезки' : 'Конец обрезки'}
          aria-valuemin={isStart ? 0 : Math.round((safeStart + minimum) * 1000) / 1000}
          aria-valuemax={isStart ? Math.round((safeEnd - minimum) * 1000) / 1000 : total}
          aria-valuenow={Math.round(value * 1000) / 1000} aria-valuetext={timeLabel(value)}
          disabled={disabled || !total} onPointerDown={event => pointerDown(event, which)}
          onPointerMove={event => pointerMove(event, which)} onKeyDown={event => keyDown(event, which)}>
          <span aria-hidden="true" />
        </button>;
      })}
    </div>
    <div className="penx-video-trim-times" aria-live="off">
      <span>{showPosition ? <><time aria-label="Позиция воспроизведения">{timeLabel(currentTime)}</time> / </> : null}<time aria-label="Длительность видео">{timeLabel(total)}</time></span>
      <span>Выбрано {timeLabel(safeEnd - safeStart)}</span>
    </div>
  </section>;
}
