import { useEffect, useRef, useState } from 'react';
import { request } from '../api/api';
import AvatarCropDialog from './AvatarCropDialog';
import './Groups.css';

export default function ChannelCreateDialog({ palette, onClose, onCreated }) {
  const [name, setName] = useState(''), [description, setDescription] = useState(''), [visibility, setVisibility] = useState('PUBLIC'), [slug, setSlug] = useState('');
  const [avatarUrl, setAvatarUrl] = useState(''), [crop, setCrop] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const file = useRef(null);
  useEffect(() => () => { if (crop?.startsWith('blob:')) URL.revokeObjectURL(crop); }, [crop]);
  async function create(e) {
    e.preventDefault(); if (busy || !name.trim()) return;
    setBusy(true); setError('');
    try { const channel = await request('/api/channels', { method: 'POST', body: JSON.stringify({ name: name.trim(), description: description.trim(), avatarUrl: avatarUrl || null, visibility, slug: visibility === 'PUBLIC' ? slug.trim() : null }) }); onCreated(channel); }
    catch (err) { if (err.name !== 'AbortError') setError(err.message || 'Не удалось создать канал'); }
    finally { setBusy(false); }
  }
  return <div className="penx-group-overlay" style={{ '--group-bg': palette.pageBg, '--group-card': palette.cardBg, '--group-input': palette.inputBg, '--group-text': palette.text, '--group-muted': palette.muted, '--group-border': palette.border, '--group-accent': palette.accent }}>
    {crop && <AvatarCropDialog source={crop} palette={palette} onCancel={() => setCrop(null)} onApply={value => { setAvatarUrl(value); setCrop(null); }}/>}<form className="penx-group-panel" role="dialog" aria-modal="true" aria-label="Создать канал" onSubmit={create}>
      <header><button type="button" onClick={onClose} disabled={busy}>Отмена</button><strong>Новый канал</strong><button disabled={busy || !name.trim() || (visibility === 'PUBLIC' && !slug.trim())}>Создать</button></header>
      <div className="penx-group-content"><button type="button" className="penx-group-picture" onClick={() => file.current?.click()} aria-label="Фотография канала">{avatarUrl ? <img src={avatarUrl} alt=""/> : '+'}</button><input ref={file} type="file" accept="image/*" hidden onChange={e => { const selected=e.target.files?.[0]; e.target.value=''; if (selected) setCrop(URL.createObjectURL(selected)); }}/>
        <label>Название<input maxLength={100} required value={name} onChange={e => setName(e.target.value)}/></label><label>Описание<textarea maxLength={500} value={description} onChange={e => setDescription(e.target.value)}/></label>
        <label>Тип канала<select value={visibility} onChange={e => setVisibility(e.target.value)}><option value="PUBLIC">Публичный</option><option value="PRIVATE">Приватный</option></select></label>
        {visibility === 'PUBLIC' && <label>Публичный адрес<input maxLength={40} required value={slug} onChange={e => setSlug(e.target.value)} placeholder="channel_name" autoCapitalize="none"/></label>}
        {error && <p role="alert">{error}</p>}
      </div>
    </form>
  </div>;
}
