import { useEffect, useRef, useState } from 'react';
import './AvatarCropDialog.css';

const SIZE = 280;
const clamp = (value, bound) => Math.max(-bound, Math.min(bound, value));

export default function AvatarCropDialog({ source, palette, onApply, onCancel }) {
  const dialog = useRef(null);
  const canvas = useRef(null);
  const image = useRef(null);
  const drag = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const previous = document.activeElement;
    dialog.current.showModal();
    const img = new Image();
    let alive = true;
    img.onload = () => { if (alive) { image.current = img; setReady(true); } };
    img.onerror = () => { if (alive) setError('Не удалось открыть изображение'); };
    img.src = source;
    return () => { alive = false; previous?.focus(); };
  }, [source]);
  useEffect(() => {
    if (!ready) return;
    const img = image.current;
    const turned = rotation % 180 !== 0;
    const width = turned ? img.height : img.width;
    const height = turned ? img.width : img.height;
    const scale = Math.max(SIZE / width, SIZE / height) * zoom;
    const x = clamp(offset.x, (width * scale - SIZE) / 2);
    const y = clamp(offset.y, (height * scale - SIZE) / 2);
    const ctx = canvas.current.getContext('2d');
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.save();
    ctx.translate(SIZE / 2 + x, SIZE / 2 + y);
    ctx.rotate(rotation * Math.PI / 180);
    ctx.scale(scale, scale);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    ctx.restore();
  }, [ready, zoom, rotation, offset]);
  function move(x, y) {
    const img = image.current;
    if (!img) return;
    const turned = rotation % 180 !== 0;
    const width = turned ? img.height : img.width;
    const height = turned ? img.width : img.height;
    const scale = Math.max(SIZE / width, SIZE / height) * zoom;
    setOffset({ x: clamp(x, (width * scale - SIZE) / 2), y: clamp(y, (height * scale - SIZE) / 2) });
  }
  return <dialog ref={dialog} className="avatar-crop" aria-labelledby="avatar-crop-title" style={{ background: palette.panelBg, color: palette.text, borderColor: palette.border }} onCancel={event => { event.preventDefault(); onCancel(); }}>
    <h2 id="avatar-crop-title">Фото профиля</h2>
    <p id="avatar-crop-help">Перетащите фото или используйте стрелки. Выберите масштаб и поворот.</p>
    <canvas ref={canvas} width={SIZE} height={SIZE} tabIndex={0} role="img" aria-label="Предпросмотр аватара, перемещение стрелками" aria-describedby="avatar-crop-help"
      onKeyDown={event => { const delta = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[event.key]; if (delta) { event.preventDefault(); move(offset.x + delta[0], offset.y + delta[1]); } }}
      onPointerDown={event => { if (!ready) return; event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, y: event.clientY, offset }; }}
      onPointerMove={event => { if (!drag.current) return; const scale = SIZE / event.currentTarget.getBoundingClientRect().width; move(drag.current.offset.x + (event.clientX - drag.current.x) * scale, drag.current.offset.y + (event.clientY - drag.current.y) * scale); }}
      onKeyDown={event => { const steps = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }; const step = steps[event.key]; if (step) { event.preventDefault(); move(offset.x + step[0], offset.y + step[1]); } }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
    <label className="avatar-crop-zoom">Масштаб <input type="range" min="1" max="3" step="0.05" value={zoom} disabled={!ready} onChange={event => { setZoom(Number(event.target.value)); setOffset({ x: 0, y: 0 }); }} /></label>
    <button type="button" disabled={!ready} onClick={() => { setRotation(value => (value + 90) % 360); setOffset({ x: 0, y: 0 }); }}>Повернуть на 90°</button>
    {error && <p role="alert">{error}</p>}
    <div className="avatar-crop-actions"><button type="button" onClick={onCancel}>Отмена</button><button type="button" className="avatar-crop-apply" disabled={!ready} onClick={() => { try { onApply(canvas.current.toDataURL('image/png')); } catch { setError('Не удалось обработать фото'); } }}>Применить</button></div>
  </dialog>;
}
