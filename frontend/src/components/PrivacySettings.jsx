import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { request, searchUsersByPublicId } from '../api/api';
import { accountKey } from '../api/queryClient';
import './PenxRedesign.css';

const fields = [
  ['presence', 'Последнее посещение'],
  ['email', 'Электронная почта'],
  ['birthday', 'День рождения'],
  ['forward', 'Пересылка сообщений'],
  ['avatar', 'Фотография профиля'],
  ['bio', 'О себе'],
];
const audiences = { EVERYONE: 'Все', NOBODY: 'Никто' };
const endpoint = '/api/users/me/privacy';

function normalizeRule(rule) {
  if (!rule || rule.audience !== 'CONTACTS') return rule;
  return { ...rule, audience: 'NOBODY' };
}

function normalizeSettings(settings) {
  return Object.fromEntries(Object.entries(settings || {}).map(([field, rule]) => [field, normalizeRule(rule)]));
}

export default function PrivacySettings({ userId, palette, onBack, active = true }) {
  const key = accountKey(userId, 'privacy');
  const client = useQueryClient();
  const { data, isPending, error, refetch } = useQuery({
    queryKey: key, queryFn: ({ signal }) => request(endpoint, { signal }),
  });
  const settings = data ? normalizeSettings(data) : null;
  const [field, setField] = useState(null);
  useEffect(() => {
    if (!active) return;
    const canBack = event => event.preventDefault();
    const back = event => { event.preventDefault(); if (field) setField(null); else onBack(); };
    document.addEventListener('penx:edge-can-back', canBack);
    document.addEventListener('penx:edge-back', back);
    return () => { document.removeEventListener('penx:edge-can-back', canBack); document.removeEventListener('penx:edge-back', back); };
  }, [active, field, onBack]);
  const descriptor = fields.find(([id]) => id === field);
  async function save(draft) {
    const result = await request(endpoint + '/' + field, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(normalizeRule(draft)),
    });
    client.setQueryData(key, previous => ({ ...normalizeSettings(previous), [field]: normalizeRule(result) }));
    void client.invalidateQueries({ queryKey: key });
    setField(null);
  }
  return (
    <section className="penx-privacy" style={{
      '--penx-surface': palette.pageBg, '--penx-card': palette.cardBg,
      '--penx-outline': palette.border, '--penx-muted': palette.muted,
      '--penx-ink': palette.text, '--penx-accent': palette.accent,
    }}>
      <header className="penx-privacy-header">
        <button type="button" aria-label="Назад" onClick={field ? () => setField(null) : onBack}>←</button>
        <h1>{descriptor?.[1] || 'Конфиденциальность'}</h1>
      </header>
      {isPending && <p role="status">Загрузка настроек…</p>}
      {error && !data && <><p role="alert">{error.message}</p><button type="button" onClick={() => refetch()}>Повторить</button></>}
      {settings && (field ? <PrivacyRule key={field} field={field} rule={settings[field]} userId={userId} save={save} /> :
        <div className="penx-privacy-card">
          {fields.map(([id, label]) => <button type="button" key={id} className="penx-privacy-row"
            onClick={() => setField(id)} disabled={!settings[id]}>
            <span>{label}</span><span className="penx-privacy-value">{audiences[settings[id]?.audience]} <span aria-hidden="true">›</span></span>
          </button>)}
        </div>)}
    </section>
  );
}

function PrivacyRule({ field, rule, userId, save }) {
  const [draft, setDraft] = useState(() => ({ audience: rule.audience, allow: rule.allow, deny: rule.deny }));
  const [names, setNames] = useState({});
  const [list, setList] = useState('allow');
  const [search, setSearch] = useState('');
  const [matches, setMatches] = useState([]);
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function searchPeople(event) {
    event.preventDefault();
    const term = search.trim().replace(/^@/, '');
    if (term.length < 2) return;
    setSearching(true);
    setError('');
    try {
      const result = await searchUsersByPublicId(term, userId);
      setMatches((Array.isArray(result) ? result : []).filter(person => person.id !== userId));
      setSearched(true);
    } catch (failure) { setError(failure.message); }
    finally { setSearching(false); }
  }
  function add(person) {
    const other = list === 'allow' ? 'deny' : 'allow';
    setNames(previous => ({ ...previous, [person.id]: person.username || '@' + person.publicId }));
    setDraft(previous => ({ ...previous, [list]: [...new Set([...previous[list], person.id])],
      [other]: previous[other].filter(id => id !== person.id) }));
    setMatches([]);
    setSearched(false);
    setSearch('');
  }
  async function submit() {
    setSaving(true);
    setError('');
    try { await save(draft); }
    catch (failure) { setError(failure.message); setSaving(false); }
  }
  return <>
    <fieldset className="penx-privacy-card" disabled={saving}>
      <legend>Кому доступно</legend>
      {Object.entries(audiences).map(([id, title]) => <label key={id} className="penx-privacy-row">
        {title}<input type="radio" name={field} checked={draft.audience === id}
          onChange={() => setDraft(previous => ({ ...previous, audience: id }))} />
      </label>)}
    </fieldset>
    <p className="penx-privacy-help">Явный запрет всегда имеет приоритет над разрешением.</p>
    <div className="penx-privacy-card">
      <h2>Исключения</h2>
      {Object.entries({ allow: 'Всегда разрешать', deny: 'Никогда не разрешать' }).map(([id, title]) =>
        <div className="penx-privacy-exceptions" key={id}>
          <button type="button" className="penx-privacy-row" onClick={() => { setList(id); setMatches([]); setSearched(false); }}
            aria-pressed={list === id} disabled={saving}>
            {title}<span>{draft[id].length}</span>
          </button>
          {!!draft[id].length && <ul>
            {draft[id].map(person => <li key={person}><span>{names[person] || 'Пользователь #' + person}</span>
              <button type="button" aria-label={'Убрать ' + (names[person] || person)} disabled={saving}
                onClick={() => setDraft(previous => ({ ...previous, [id]: previous[id].filter(value => value !== person) }))}>×</button>
            </li>)}
          </ul>}
        </div>)}
      <form className="penx-privacy-search" onSubmit={searchPeople}>
        <input aria-label="Найти по @publicId" placeholder="Поиск по @publicId" value={search}
          onChange={event => { setSearch(event.target.value); setMatches([]); setSearched(false); }} disabled={searching || saving} />
        <button type="submit" disabled={searching || saving || search.trim().length < 2}>Найти</button>
      </form>
      {matches.map(person => <button type="button" key={person.id} className="penx-privacy-row" onClick={() => add(person)}>
        <span>{person.username}</span><span className="penx-privacy-value">@{person.publicId} +</span>
      </button>)}
      {searched && !matches.length && <p className="penx-privacy-help" role="status">Пользователи не найдены.</p>}
    </div>
    {error && <p role="alert">{error}</p>}
    <button className="penx-privacy-save" type="button" disabled={saving} onClick={submit}>Сохранить</button>
  </>;
}
