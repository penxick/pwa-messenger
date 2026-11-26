import { useEffect, useState } from 'react';
import { authFetch } from '../api/api';
import ProtectedImage from './ProtectedImage';

const pageSize = 50;

export default function StoryShareDialog({ user, profile, palette, busy, onClose, onPublish }) {
  const [visibility, setVisibility] = useState('ALL');
  const [selected, setSelected] = useState([]);
  const [excluded, setExcluded] = useState([]);
  const [saveToProfile, setSaveToProfile] = useState(false);
  const [picker, setPicker] = useState(null);
  const [people, setPeople] = useState([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    if (!picker) return;
    const controller = new AbortController();
    async function load() {
      setLoading(true); setError('');
      try {
        const response = await authFetch(`/api/groups/candidates?limit=${pageSize}&offset=${offset}`, { signal: controller.signal });
        if (!response.ok) throw new Error('Не удалось загрузить пользователей');
        const result = await response.json();
        if (!controller.signal.aborted) {
          const list = Array.isArray(result) ? result : [];
          setPeople(current => offset === 0 ? list : [...current, ...list.filter(person => !current.some(item => item.id === person.id))]);
          setMore(list.length === pageSize);
        }
      } catch (e) { if (!controller.signal.aborted) setError(e.message); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [picker, offset]);

  const openPicker = mode => { setPicker(mode); setPeople([]); setOffset(0); setMore(false); setQuery(''); setError(''); };
  const values = picker === 'selected' ? selected : excluded;
  const setValues = picker === 'selected' ? setSelected : setExcluded;
  const toggle = id => setValues(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  const filtered = people.filter(person => `${person.username || ''} ${person.publicId || ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const accountName = profile?.username || user?.username || 'Пользователь';
  const avatar = profile?.avatarUrl || user?.avatarUrl;

  return <div className="penx-share-backdrop" role="presentation" style={{ '--share-bg': palette.pageBg, '--share-panel': palette.panelBg, '--share-card': palette.cardBg, '--share-text': palette.text, '--share-muted': palette.muted, '--share-border': palette.border, '--share-accent': palette.accent }}>
    <section className="penx-share-dialog" role="dialog" aria-modal="true" aria-label={picker ? (picker === 'selected' ? 'Выбранные пользователи' : 'Исключения') : 'Поделиться историей'}>
      {picker ? <>
        <header className="penx-share-header"><button type="button" aria-label="Назад к публикации" onClick={() => setPicker(null)}>‹</button><strong>{picker === 'selected' ? 'Выбранные пользователи' : 'Исключения'}</strong><button type="button" onClick={() => setPicker(null)}>Готово</button></header>
        <div className="penx-share-picker"><input type="search" aria-label="Поиск пользователей" placeholder="Поиск" value={query} onChange={event => setQuery(event.target.value)}/>
          <p className="penx-share-hint">Люди, с которыми вы обменивались личными сообщениями</p>
          {filtered.map(person => <label key={person.id} className="penx-share-person"><span className="penx-share-initial">{(person.username || '?')[0].toUpperCase()}</span><span>{person.username}<small>{person.publicId ? `@${person.publicId}` : ''}</small></span><input type="checkbox" checked={values.includes(person.id)} onChange={() => toggle(person.id)} /></label>)}
          {error && <p role="alert">{error}</p>}{!loading && people.length === 0 && !error && <p className="penx-share-hint">Пока нет доступных пользователей</p>}
          {more && <button type="button" className="penx-share-more" disabled={loading} onClick={() => setOffset(current => current + pageSize)}>Загрузить ещё</button>}
          {loading && <p className="penx-share-hint">Загрузка…</p>}
        </div>
      </> : <>
        <header className="penx-share-header"><button type="button" aria-label="Закрыть настройки публикации" disabled={busy} onClick={onClose}>×</button><strong>Поделиться историей</strong><span /></header>
        <div className="penx-share-content">
          <h3>Опубликовать от имени</h3>
          <div className="penx-share-account">{avatar ? <ProtectedImage src={avatar} alt="" /> : <span className="penx-share-initial">{accountName[0].toUpperCase()}</span>}<div><strong>{accountName}</strong><small>Личный аккаунт</small></div></div>
          <h3>Кто видит эту историю</h3>
          <div className="penx-share-audience">
            <label><input type="radio" name="story-visibility" checked={visibility === 'ALL'} onChange={() => setVisibility('ALL')}/><span><strong>Все</strong><small>Пользователи, с которыми вы общались</small></span></label>
            <label><input type="radio" name="story-visibility" checked={visibility === 'SELECTED'} onChange={() => { setVisibility('SELECTED'); openPicker('selected'); }}/><span><strong>Выбранные пользователи</strong><small>{selected.length ? `Выбрано: ${selected.length}` : 'Выберите, кому показать историю'}</small></span><button type="button" onClick={event => { event.preventDefault(); setVisibility('SELECTED'); openPicker('selected'); }}>Выбрать</button></label>
            <button type="button" className="penx-share-exclusions" onClick={() => openPicker('excluded')}>Добавить исключения{excluded.length ? ` · ${excluded.length}` : ''} ›</button>
          </div>
          <label className="penx-share-save"><span>Опубликовать в моём профиле</span><input type="checkbox" role="switch" checked={saveToProfile} onChange={event => setSaveToProfile(event.target.checked)} /></label>
          <p className="penx-share-hint">Если включено, история останется в профиле после 24 часов и будет видна только выбранной аудитории.</p>
        </div>
        <footer className="penx-share-footer"><button type="button" disabled={busy || (visibility === 'SELECTED' && selected.length === 0)} onClick={() => onPublish({ visibility, selectedUserIds: selected, excludedUserIds: excluded, saveToProfile })}>{busy ? 'Публикация…' : 'Опубликовать историю'}</button></footer>
      </>}
    </section>
  </div>;
}
