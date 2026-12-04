import { useCallback, useEffect, useRef, useState } from 'react';
import { request } from '../api/api';
import AvatarCropDialog from './AvatarCropDialog';
import ProtectedImage from './ProtectedImage';
import ContactInfoPanel from './ContactInfoPanel';
import './Groups.css';

const PAGE = 50;
const json = value => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
const display = member => member.username || member.name || 'Участник';

export default function GroupInfoPanel({ chatId, palette, messages, historyRevision, clearedThrough, onClose, onChanged, onLeft }) {
  const [group, setGroup] = useState(null), [members, setMembers] = useState([]), [bans, setBans] = useState([]), [candidates, setCandidates] = useState([]);
  const [name, setName] = useState(''), [description, setDescription] = useState(''), [avatar, setAvatar] = useState(null), [crop, setCrop] = useState(null);
  const [more, setMore] = useState(false), [candidateMore, setCandidateMore] = useState(false), [bansMore, setBansMore] = useState(false), [adding, setAdding] = useState(false), [selected, setSelected] = useState([]), [invite, setInvite] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [confirm, setConfirm] = useState(null);
  const [showMaterials, setShowMaterials] = useState(false);
  const file = useRef(null), sequence = useRef(0);
  const base = `/api/groups/${encodeURIComponent(chatId)}`;
  const theme = { '--group-bg': palette.pageBg, '--group-card': palette.cardBg, '--group-input': palette.inputBg, '--group-text': palette.text, '--group-muted': palette.muted, '--group-border': palette.border, '--group-accent': palette.accent };

  const load = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const [data, people] = await Promise.all([request(base), request(`${base}/members?limit=${PAGE}&offset=0`)]);
      if (current !== sequence.current) return;
      setGroup(data); setName(data.name || ''); setDescription(data.description || ''); setMembers(people); setMore(people.length === PAGE);
    } catch (e) { if (current === sequence.current && e.name !== 'AbortError') setError(e.message || 'Не удалось загрузить беседу'); }
  }, [base]);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([request(base, { signal: controller.signal }), request(`${base}/members?limit=${PAGE}&offset=0`, { signal: controller.signal })]).then(([data, people]) => {
      setGroup(data); setName(data.name || ''); setDescription(data.description || ''); setMembers(people); setMore(people.length === PAGE);
    }).catch(e => { if (e.name !== 'AbortError') setError(e.message || 'Не удалось загрузить беседу'); });
    return () => controller.abort();
  }, [base]);
  useEffect(() => () => { if (crop?.startsWith('blob:')) URL.revokeObjectURL(crop); }, [crop]);
  useEffect(() => {
    const can = e => { e.preventDefault(); };
    const back = e => { e.preventDefault(); onClose(); };
    document.addEventListener('penx:edge-can-back', can); document.addEventListener('penx:edge-back', back);
    return () => { document.removeEventListener('penx:edge-can-back', can); document.removeEventListener('penx:edge-back', back); };
  }, [onClose]);
  async function action(operation, refresh = true) {
    if (busy) return; setBusy(true); setError('');
    try { await operation(); if (refresh) { await load(); onChanged?.(); } }
    catch (e) { if (e.name !== 'AbortError') setError(e.message || 'Не удалось выполнить действие'); }
    finally { setBusy(false); }
  }
  const owner = group?.myRole === 'OWNER';
  const canEdit = owner || Boolean(group?.myPermissions?.canEditGroup);
  const canManage = owner || Boolean(group?.myPermissions?.canManageMembers);
  const canInvite = owner || Boolean(group?.myPermissions?.canInvite);
  async function loadCandidates(offset = 0) { await action(async () => { const next = await request(`/api/groups/candidates?limit=${PAGE}&offset=${offset}`); setCandidates(current => offset ? [...current, ...next.filter(item => !current.some(old => old.id === item.id))] : next); setCandidateMore(next.length === PAGE); setAdding(true); }, false); }
  async function rotate() { await action(async () => { setInvite(''); const result = await request(`${base}/invite/rotate`, { method: 'POST' }); setInvite(`${window.location.origin}/invite/${encodeURIComponent(result.token)}`); }, false); }
  async function loadBans(offset = 0) { await action(async () => { const next = await request(`${base}/bans?limit=${PAGE}&offset=${offset}`); setBans(current => offset ? [...current, ...next.filter(item => !current.some(old => old.id === item.id))] : next); setBansMore(next.length === PAGE); }, false); }
  return <div className="penx-group-overlay" style={theme}>
    {crop && <AvatarCropDialog source={crop} palette={palette} onCancel={() => setCrop(null)} onApply={value => { setAvatar(value); setCrop(null); }} />}
    <section className="penx-group-panel" role="dialog" aria-modal="true" aria-label="Информация о беседе">
      <header><button type="button" onClick={onClose}>← Назад</button><strong>Беседа</strong><span /></header>
      <div className="penx-group-content">
        {!group && !error && <p>Загрузка…</p>}
        {group && <>
          <button type="button" className="penx-group-picture" disabled={!canEdit} aria-label="Изменить фотографию беседы" onClick={() => file.current?.click()}>{avatar ? <img src={avatar} alt="" /> : group.avatarUrl ? <ProtectedImage src={group.avatarUrl} alt=""/> : (group.name || '?')[0].toUpperCase()}</button>
          <input ref={file} type="file" accept="image/*" hidden onChange={e => { const selectedFile=e.target.files?.[0]; e.target.value=''; if (selectedFile) setCrop(URL.createObjectURL(selectedFile)); }}/>
          {canEdit ? <><label>Название<input value={name} maxLength={100} onChange={e => setName(e.target.value)}/></label><label>Описание<textarea value={description} maxLength={500} onChange={e => setDescription(e.target.value)}/></label><button type="button" disabled={busy || !name.trim()} onClick={() => action(() => request(base, { method: 'PATCH', ...json({ name: name.trim(), description: description.trim(), ...(avatar ? { avatarUrl: avatar } : {}) }) }).then(() => setAvatar(null)))}>Сохранить</button></> : <><h2>{group.name}</h2><p>{group.description}</p></>}
          {canManage && <button type="button" disabled={busy} onClick={() => loadCandidates()}>Добавить участников</button>}
          {canInvite && <><button type="button" disabled={busy} onClick={rotate}>{invite ? 'Отозвать ссылку и создать новую' : 'Создать пригласительную ссылку'}</button>{invite && <div><label>Пригласительная ссылка<input readOnly value={invite}/></label><button type="button" onClick={() => navigator.clipboard.writeText(invite).catch(() => setError('Скопируйте ссылку вручную'))}>Копировать ссылку</button></div>}</>}
          <h3>Участники · {group.memberCount}</h3>
          {members.map(person => <div className="penx-group-person" key={person.id}>
            {person.avatarUrl ? <ProtectedImage src={person.avatarUrl} alt=""/> : <span>{display(person)[0].toUpperCase()}</span>}
            <span>{display(person)}<small>{person.role === 'OWNER' ? 'Владелец' : person.role === 'ADMIN' ? 'Администратор' : 'Участник'}</small></span>
            {owner && person.role !== 'OWNER' && <button type="button" disabled={busy} onClick={() => action(() => request(`${base}/members/${person.id}`, { method: 'PATCH', ...json({ role: person.role === 'ADMIN' ? 'MEMBER' : 'ADMIN' }) }))}>{person.role === 'ADMIN' ? 'Снять права' : 'Администратор'}</button>}
            {canManage && person.role !== 'OWNER' && (owner || person.role !== 'ADMIN') && <button type="button" disabled={busy} onClick={() => setConfirm({ type: 'remove', person })}>Удалить</button>}
          </div>)}
          {owner && members.filter(person => person.role === 'ADMIN').map(person => <fieldset key={`rights-${person.id}`}><legend>Права: {display(person)}</legend>{[['canManageMembers','Управление участниками'],['canDeleteMessages','Модерация сообщений'],['canPinMessages','Закрепление'],['canEditGroup','Информация о беседе'],['canInvite','Приглашения']].map(([key,label]) => <label key={key} className="penx-group-right"><input type="checkbox" checked={Boolean(person.permissions?.[key])} disabled={busy} onChange={e => action(() => request(`${base}/members/${person.id}`, { method: 'PATCH', ...json({ role: 'ADMIN', [key]: e.target.checked }) }))}/>{label}</label>)}</fieldset>)}
          {more && <button type="button" disabled={busy} onClick={() => action(async () => { const next = await request(`${base}/members?limit=${PAGE}&offset=${members.length}`); setMembers(current => [...current, ...next.filter(p => !current.some(old => old.id === p.id))]); setMore(next.length === PAGE); }, false)}>Загрузить ещё</button>}
          {canManage && <><button type="button" disabled={busy} onClick={() => loadBans()}>Заблокированные</button>{bans.map(person => <div className="penx-group-person" key={person.id}><span>{display(person)[0].toUpperCase()}</span><span>{display(person)}</span><button type="button" disabled={busy} onClick={() => action(async () => { await request(`${base}/bans/${person.id}`, { method: 'DELETE' }); setBans(current => current.filter(item => item.id !== person.id)); }, false)}>Разблокировать</button></div>)}{bansMore && <button type="button" disabled={busy} onClick={() => loadBans(bans.length)}>Ещё заблокированные</button>}</>}
          <button type="button" aria-expanded={showMaterials} onClick={() => setShowMaterials(value => !value)}>Общие материалы</button>
          {showMaterials && <ContactInfoPanel materialsOnly chatId={chatId} messages={messages} historyRevision={historyRevision} clearedThrough={clearedThrough} />}
          <button type="button" disabled={busy} onClick={() => setConfirm({ type: owner ? 'delete' : 'leave' })} className="penx-group-danger">{owner ? 'Удалить беседу' : 'Выйти из беседы'}</button>
        </>}
        {error && <p role="alert">{error}</p>}
      </div>
      {adding && <div className="penx-group-subdialog" role="dialog" aria-modal="true" aria-label="Добавить участников"><h3>Добавить участников</h3>{candidates.filter(p => !members.some(m => m.id === p.id)).map(p => <label className="penx-group-person" key={p.id}><span>{display(p)[0].toUpperCase()}</span><span>{display(p)}</span><input type="checkbox" checked={selected.includes(p.id)} onChange={e => setSelected(current => e.target.checked ? [...current,p.id] : current.filter(id => id !== p.id))}/></label>)}{candidateMore && <button type="button" disabled={busy} onClick={() => loadCandidates(candidates.length)}>Загрузить ещё</button>}<button type="button" onClick={() => { setAdding(false); setSelected([]); }}>Отмена</button><button type="button" disabled={!selected.length || busy} onClick={() => action(async () => { await request(`${base}/members`, { method: 'POST', ...json({ memberIds: selected }) }); setAdding(false); setSelected([]); })}>Добавить</button></div>}
      {confirm && <div className="penx-group-subdialog" role="dialog" aria-modal="true" aria-label="Подтверждение"><p>{confirm.type === 'delete' ? 'Удалить беседу для всех участников?' : confirm.type === 'leave' ? 'Выйти из беседы?' : `Удалить ${display(confirm.person)} из беседы? Пользователь не сможет вступить снова, пока администратор не разблокирует его.`}</p><button type="button" onClick={() => setConfirm(null)}>Отмена</button><button type="button" disabled={busy} onClick={() => action(async () => { if (confirm.type === 'delete') await request(base, { method: 'DELETE' }); else if (confirm.type === 'leave') await request(`${base}/members/me`, { method: 'DELETE' }); else await request(`${base}/members/${confirm.person.id}?ban=true`, { method: 'DELETE' }); if (confirm.type === 'remove') setConfirm(null); else onLeft(); }, confirm.type === 'remove')}>{confirm.type === 'leave' ? 'Выйти' : 'Удалить'}</button></div>}
    </section>
  </div>;
}
