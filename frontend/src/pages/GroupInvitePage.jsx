import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { request } from '../api/api';
import ProtectedImage from '../components/ProtectedImage';
import '../components/Groups.css';

export default function GroupInvitePage({ authenticated }) {
  const { token } = useParams(), navigate = useNavigate(), location = useLocation();
  const [group, setGroup] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { const controller = new AbortController(); request(`/api/group-invites/${encodeURIComponent(token)}`, { signal: controller.signal }).then(setGroup).catch(e => { if (e.name !== 'AbortError') setError(e.message || 'Приглашение недоступно'); }); return () => controller.abort(); }, [token]);
  async function join() {
    if (!authenticated) { navigate('/login', { state: { returnTo: location.pathname } }); return; }
    setBusy(true); setError('');
    try { const result = await request(`/api/group-invites/${encodeURIComponent(token)}`, { method: 'POST' }); navigate(`/chats/${result.chatId ?? result.id}`, { replace: true }); }
    catch (e) { setError(e.message || 'Не удалось вступить в беседу'); }
    finally { setBusy(false); }
  }
  return <main className="penx-group-overlay" style={{ '--group-bg': '#071631', '--group-card': '#091b39', '--group-input': '#06142b', '--group-text': '#fff', '--group-muted': '#9ca3af', '--group-border': '#13294d', '--group-accent': '#a100ff' }}><section className="penx-group-panel"><header><strong>Приглашение в беседу</strong></header><div className="penx-group-content">{group ? <><div className="penx-group-picture">{group.avatarUrl ? <ProtectedImage src={group.avatarUrl} alt="" /> : (group.name || '?')[0]}</div><h2>{group.name}</h2><p>{group.memberCount} участников</p><button type="button" disabled={busy} onClick={join}>{busy ? 'Выполняется…' : authenticated ? 'Вступить' : 'Войти и вступить'}</button></> : !error && <p>Загрузка…</p>}{error && <p role="alert">{error}</p>}<button type="button" onClick={() => navigate(authenticated ? '/chats' : '/login')}>Назад</button></div></section></main>;
}
