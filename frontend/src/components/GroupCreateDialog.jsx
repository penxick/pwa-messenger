import { useEffect, useRef, useState } from 'react';
import { request } from '../api/api';
import AvatarCropDialog from './AvatarCropDialog';
import ProtectedImage from './ProtectedImage';
import './Groups.css';

const PAGE_SIZE = 50;

export default function GroupCreateDialog({ palette, onClose, onCreated }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [crop, setCrop] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [selected, setSelected] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null), [invite, setInvite] = useState('');
  const fileRef = useRef(null);
  const pending = useRef(false);

  async function load(offset = 0) {
    if (pending.current) return;
    pending.current = true; setLoading(true);
    try {
      const result = await request(`/api/groups/candidates?limit=${PAGE_SIZE}&offset=${offset}`);
      const list = Array.isArray(result) ? result : result.items || [];
      setCandidates(previous => offset ? [...previous, ...list.filter(item => !previous.some(old => old.id === item.id))] : list);
      setHasMore(list.length === PAGE_SIZE);
    } catch (e) { if (e.name !== 'AbortError') setError(e.message || 'Не удалось загрузить участников'); }
    finally { pending.current = false; setLoading(false); }
  }
  useEffect(() => {
    const controller = new AbortController();
    request(`/api/groups/candidates?limit=${PAGE_SIZE}&offset=0`, { signal: controller.signal }).then(result => {
      const list = Array.isArray(result) ? result : result.items || [];
      setCandidates(list); setHasMore(list.length === PAGE_SIZE);
    }).catch(e => { if (e.name !== 'AbortError') setError(e.message || 'Не удалось загрузить участников'); });
    return () => controller.abort();
  }, []);
  useEffect(() => () => { if (crop?.startsWith('blob:')) URL.revokeObjectURL(crop); }, [crop]);

  async function create(e) {
    e.preventDefault(); if (busy || !name.trim()) return;
    setBusy(true); setError('');
    try {
      const group = await request('/api/groups', { method: 'POST', body: JSON.stringify({ name: name.trim(), description: description.trim(), avatarUrl: avatarUrl || null, memberIds: selected }) });
      setCreated(group);
      try {
        const invitation = await request(`/api/groups/${encodeURIComponent(group.chatId ?? group.id)}/invite/rotate`, { method: 'POST' });
        setInvite(`${window.location.origin}/invite/${encodeURIComponent(invitation.token)}`);
      } catch { setError('Беседа создана. Ссылку можно создать позже в её настройках.'); }
    } catch (err) { setError(err.message || 'Не удалось создать беседу'); }
    finally { setBusy(false); }
  }
  return <div className="penx-group-overlay" style={{ '--group-bg': palette.pageBg, '--group-card': palette.cardBg, '--group-input': palette.inputBg, '--group-text': palette.text, '--group-muted': palette.muted, '--group-border': palette.border, '--group-accent': palette.accent }}>
    {crop && <AvatarCropDialog source={crop} palette={palette} onCancel={() => setCrop(null)} onApply={value => { setAvatarUrl(value); setCrop(null); }} />}
    <form className="penx-group-panel" role="dialog" aria-modal="true" aria-label="Создать беседу" onSubmit={create}>
      <header><button type="button" disabled={busy} onClick={() => created ? onCreated(created) : onClose()}>{created ? 'Закрыть' : 'Отмена'}</button><strong>{created ? 'Беседа создана' : 'Новая беседа'}</strong>{!created && <button type="submit" disabled={busy || !name.trim()}>{busy ? 'Создание…' : 'Создать'}</button>}</header>
      <div className="penx-group-content">
        {created ? <><h2>{created.name || name}</h2>{busy && <p>Создаём пригласительную ссылку…</p>}{invite && <><label>Пригласительная ссылка<input readOnly value={invite}/></label><button type="button" onClick={() => navigator.clipboard.writeText(invite).catch(() => setError('Скопируйте ссылку вручную'))}>Копировать ссылку</button></>}{error && <p role="alert">{error}</p>}<button type="button" disabled={busy} onClick={() => onCreated(created)}>Открыть беседу</button></> : <>
        <button type="button" className="penx-group-picture" onClick={() => fileRef.current?.click()} aria-label="Установить фотографию беседы">{avatarUrl ? <img src={avatarUrl} alt=""/> : '+'}</button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) setCrop(URL.createObjectURL(file)); }}/>
        <label>Название<input maxLength={100} value={name} onChange={e => setName(e.target.value)} required placeholder="Название беседы" /></label>
        <label>Описание<textarea maxLength={500} value={description} onChange={e => setDescription(e.target.value)} placeholder="Описание (необязательно)" /></label>
        <h3>Участники</h3><p>Выберите пользователей, с которыми вы общались.</p>
        {candidates.map(person => <label className="penx-group-person" key={person.id}>
          {person.avatarUrl ? <ProtectedImage src={person.avatarUrl} alt=""/> : <span>{(person.username || '?')[0].toUpperCase()}</span>}
          <span>{person.username}<small>{person.publicId ? `@${person.publicId}` : ''}</small></span>
          <input type="checkbox" checked={selected.includes(person.id)} onChange={e => setSelected(current => e.target.checked ? [...current, person.id] : current.filter(id => id !== person.id))}/>
        </label>)}
        {hasMore && <button type="button" disabled={loading} onClick={() => load(candidates.length)}>Загрузить ещё</button>}
        {!loading && !candidates.length && <p>Пока нет доступных участников.</p>}
        {error && <p role="alert">{error}</p>}
        </>}
      </div>
    </form>
  </div>;
}
