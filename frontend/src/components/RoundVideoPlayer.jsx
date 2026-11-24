import './RoundVideoPlayer.css';

export default function RoundVideoPlayer({ src, poster, expanded = false, playing = false, muted = false,
  loading = false, error = false, duration = 0, currentTime = 0, flip = false, videoRef,
  onLoad, onTogglePlay, onToggleMute, onSeek, onTimeUpdate, onLoadedMetadata, onEnded, onError, onPlaying, onPause, onSeeking }) {
  const length = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const progress = length ? Math.min(1, Math.max(0, currentTime / length)) : 0;
  const seek = event => {
    if (!length || !onSeek) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const angle = Math.atan2(event.clientY - bounds.top - bounds.height / 2, event.clientX - bounds.left - bounds.width / 2);
    const fraction = ((angle + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
    onSeek(fraction * length);
  };
  const keyboardSeek = event => {
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 5 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -5 : 0;
    if (delta && length) { event.preventDefault(); onSeek?.(Math.max(0, Math.min(length, currentTime + delta))); }
  };
  return <div className={`penx-round-player${expanded ? ' is-expanded' : ''}${playing ? ' is-playing' : ''}`}>
    {poster && <img className="penx-round-player-image" src={poster} alt="" />}
    {src && <video key={src} ref={videoRef} className={`penx-round-player-image${flip ? ' is-flipped' : ''}`} src={src} onClick={onTogglePlay}
      muted={muted} playsInline preload="metadata" onTimeUpdate={onTimeUpdate} onLoadedMetadata={onLoadedMetadata}
      onEnded={onEnded} onError={onError} onPlaying={onPlaying} onPause={onPause} onSeeking={onSeeking} />}
    {expanded && <svg className="penx-round-player-ring" viewBox="0 0 100 100" aria-hidden="true">
      {!playing && <circle cx="50" cy="50" r="47" className="penx-round-player-track" />}
      <circle cx="50" cy="50" r="47" pathLength="100" className="penx-round-player-progress" strokeDasharray={`${progress * 100} 100`} />
      {!playing && <circle cx={50 + 47 * Math.sin(progress * Math.PI * 2)} cy={50 - 47 * Math.cos(progress * Math.PI * 2)} r="2.3" className="penx-round-player-handle" />}
    </svg>}
    {expanded && !playing && length > 0 && <div className="penx-round-player-seek" role="slider" tabIndex={0}
      aria-label="Позиция видеосообщения" aria-valuemin={0} aria-valuemax={length} aria-valuenow={Math.min(length, Math.max(0, currentTime))}
      onKeyDown={keyboardSeek} onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); seek(event); }}
      onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) seek(event); }} />}
    {loading ? <span className="penx-round-player-loading" role="status" aria-label="Загрузка видеосообщения" /> :
      !src ? <button type="button" className="penx-round-player-center" aria-label={error ? 'Повторить загрузку видеосообщения' : 'Загрузить видеосообщение'} onClick={onLoad}>{error ? '↻' : '↓'}</button> :
      <button type="button" className={`penx-round-player-center${playing ? ' is-hidden' : ''}`} aria-label={playing ? 'Пауза видеосообщения' : 'Воспроизвести видеосообщение'} onClick={onTogglePlay}>{playing ? 'Ⅱ' : '▶'}</button>}
    {expanded && src && <button type="button" className="penx-round-player-sound" aria-label={muted ? 'Включить звук' : 'Выключить звук'} onClick={onToggleMute}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z" fill="currentColor" />{muted ? <path d="m17 9 4 6m0-6-4 6" stroke="currentColor" strokeWidth="2" /> : <path d="M16 8c2 2 2 6 0 8m3-11c4 4 4 10 0 14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}</svg>
    </button>}
  </div>;
}
