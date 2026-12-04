import { useEffect, useRef, useState } from 'react';
import { authFetch } from '../api/api';
import ProtectedImage from './ProtectedImage';
import StoryShareDialog from './StoryShareDialog';
import './Stories.css';

async function call(path, options = {}) {
  const response = await authFetch(path, options);
  if (!response.ok) throw new Error('Не удалось выполнить действие. Попробуйте ещё раз.');
  if (response.status === 204) return null;
  const type = response.headers.get('content-type') || '';
  return type.includes('json') ? response.json() : null;
}

export function StoryMedia({ story, onEnded, paused, onProgress, onReady }) {
  const videoRef = useRef(null);
  const [url, setUrl] = useState('');
  useEffect(() => { const video = videoRef.current; if (!video) return; if (paused) video.pause(); else video.play().catch(() => {}); }, [paused, url]);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [compatible, setCompatible] = useState(false);
  useEffect(() => {
    const controller = new AbortController(); let objectUrl;

    authFetch(`/api/stories/${story.id}/${compatible ? 'compatible' : 'media'}`, { signal: controller.signal }).then(r => {
      if (!r.ok) throw new Error('media'); return r.blob();
    }).then(blob => { if (!controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); } }).catch(e => { if (e.name !== 'AbortError') setError(true); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [story.id, attempt, compatible]);
  if (error) return <button onClick={e => { e.stopPropagation(); setUrl(''); setError(false); setAttempt(value => value + 1); }}>Не удалось загрузить историю. Повторить</button>;
  if (!url) return <span>Загрузка…</span>;
  return story.mediaType?.toLowerCase().includes('video') ? <video ref={videoRef} key={url} src={url} autoPlay muted playsInline controls onError={() => { if (!compatible) { setUrl(''); setCompatible(true); } else setError(true); }} onLoadedData={onReady} onTimeUpdate={e => onProgress(e.currentTarget.duration ? e.currentTarget.currentTime / e.currentTarget.duration : 0)} onEnded={onEnded} onClick={e => e.stopPropagation()} /> : <img src={url} alt="История" onLoad={onReady} />;
}

export default function Stories({ user, profile, palette, active, onCreateGroup, initialReference, onCloseViewer }) {
  const [chooseSource, setChooseSource] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [authors, setAuthors] = useState(() => initialReference ? [{ authorId: initialReference.authorId, authorName: initialReference.authorName, stories: [{ id: initialReference.storyId, mediaType: initialReference.mediaType, description: initialReference.description, createdAt: initialReference.createdAt }] }] : []), [authorsMore, setAuthorsMore] = useState(false), [authorsBusy, setAuthorsBusy] = useState(false), [draft, setDraft] = useState(null), [description, setDescription] = useState('');
  const [selection, setSelection] = useState(() => initialReference ? { author: 0, story: 0 } : null), [reply, setReply] = useState(''), [viewers, setViewers] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [paused, setPaused] = useState(false);
  const file = useRef(null), camera = useRef(null), viewerStoryRef = useRef(null), touch = useRef(null), touchStarted = useRef(0), suppressClick = useRef(false);
  const [viewersBusy, setViewersBusy] = useState(false), [viewersMore, setViewersMore] = useState(false);
  const [progress, setProgress] = useState(0), [loadedId, setLoadedId] = useState(null), [replyFocused, setReplyFocused] = useState(false);
  const refresh = () => initialReference ? Promise.resolve() : call('/api/stories?limit=30&offset=0').then(data => { const list = Array.isArray(data) ? data : []; setAuthors(list); setAuthorsMore(list.length === 30); }).catch(() => {});
  async function loadMoreAuthors() { if (authorsBusy) return; setAuthorsBusy(true); try { const list = await call(`/api/stories?limit=30&offset=${authors.length}`); setAuthors(current => [...current, ...list.filter(item => !current.some(author => author.authorId === item.authorId))]); setAuthorsMore(list.length === 30); } catch (e) { setError(e.message); } finally { setAuthorsBusy(false); } }
  useEffect(() => { if (!initialReference && active && user?.id) { let alive = true; call('/api/stories?limit=30&offset=0').then(data => { if (alive) { const list = Array.isArray(data) ? data : []; setAuthors(list); setAuthorsMore(list.length === 30); } }).catch(() => {}); return () => { alive = false; }; } }, [active, user?.id, initialReference]);
  const author = selection === null ? null : authors[selection.author];
  const story = author?.stories?.[selection.story];
  const storyId = story?.id;
  useEffect(() => { if (storyId) call(`/api/stories/${storyId}/views`, { method: 'POST' }).catch(() => {}); }, [storyId]);
  const advance = (direction) => { viewerStoryRef.current = null; setViewers(null); if (!selection) return; let ai = selection.author, si = selection.story + direction; if (si >= authors[ai].stories.length) { ai++; si = 0; } if (si < 0) { ai--; si = (authors[ai]?.stories.length || 1) - 1; } if (ai < 0 || ai >= authors.length) { setSelection(null); if (onCloseViewer) onCloseViewer(); else refresh(); } else setSelection({ author: ai, story: si }); };
  const clock = useRef({ id: null, remaining: 5000 });
  const advanceRef = useRef(advance);
  useEffect(() => { advanceRef.current = advance; });
  const isVideo = story?.mediaType?.toLowerCase().includes('video');
  useEffect(() => {
    if (!storyId) { clock.current = { id: null, remaining: 5000 }; return; }
    if (clock.current.id !== storyId) clock.current = { id: storyId, remaining: 5000 };
    if (paused || viewers || replyFocused || isVideo || loadedId !== storyId) return;
    const started = Date.now();
    const timer = setTimeout(() => advanceRef.current(1), clock.current.remaining);
    return () => { clearTimeout(timer); clock.current.remaining = Math.max(0, clock.current.remaining - (Date.now() - started)); };
  }, [storyId, paused, isVideo, loadedId, viewers, replyFocused]);
  async function loadViewers(id, reset = false) {
    if (viewersBusy) return;
    viewerStoryRef.current = id;
    setViewersBusy(true);
    try {
      const list = await call(`/api/stories/${id}/views?limit=50&offset=${reset ? 0 : viewers?.length || 0}`);
      if (viewerStoryRef.current !== id) return;
      setViewers(current => reset ? list : [...(current || []), ...list.filter(item => !(current || []).some(existing => existing.id === item.id))]);
      setViewersMore(list.length === 50);
    } catch (e) { if (viewerStoryRef.current === id) setError(e.message); }
    finally { setViewersBusy(false); }
  }
  async function publish(settings) { if (!draft || busy) return; setBusy(true); setError(''); try { const body = new FormData(); body.append('file', draft); body.append('description', description); body.append('visibility', settings.visibility); body.append('saveToProfile', String(settings.saveToProfile)); settings.selectedUserIds.forEach(id => body.append('selectedUserIds', String(id))); settings.excludedUserIds.forEach(id => body.append('excludedUserIds', String(id))); await call('/api/stories', { method: 'POST', body }); setShareOpen(false); setDraft(null); setDescription(''); await refresh(); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  const myIndex = authors.findIndex(a => String(a.authorId) === String(user?.id));
  return <>
    {!initialReference && <>
    <div className="penx-stories-actions"><button aria-label="Создать историю" onClick={() => setChooseSource(true)}><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M7 12h10"/></svg></button><button aria-label="Создать беседу или канал" onClick={onCreateGroup}><svg viewBox="0 0 24 24"><path d="M12 5H5v14h14v-7M10 14l9-9 2 2-9 9-3 1z"/></svg></button></div>
    {chooseSource && <div className="penx-story-source" role="dialog" aria-label="Источник истории"><button onClick={() => { setChooseSource(false); file.current?.click(); }}>Фото или видео из галереи</button><button onClick={() => { setChooseSource(false); camera.current?.click(); }}>Снять на камеру</button><button onClick={() => setChooseSource(false)}>Отмена</button></div>}
    <input ref={camera} type="file" accept="image/*,video/*" capture="environment" hidden onChange={e => { setChooseSource(false); setDescription(''); setError(''); setDraft(e.target.files?.[0] || null); e.target.value = ''; }} />
    <input ref={file} type="file" accept="image/*,video/*" hidden onChange={e => { setChooseSource(false); setDescription(''); setError(''); setDraft(e.target.files?.[0] || null); e.target.value = ''; }} />
    {!active ? null : <div className="penx-stories-strip" style={{ color: palette.text }}><button onClick={() => myIndex >= 0 ? setSelection({ author: myIndex, story: 0 }) : file.current?.click()}><span className="penx-story-avatar">{(profile?.avatarUrl || user?.avatarUrl) ? <ProtectedImage src={profile?.avatarUrl || user?.avatarUrl} alt="" /> : (user?.username || 'Я')[0]}<b onClick={e => { e.stopPropagation(); file.current?.click(); }}>+</b></span><small>Моя история</small></button>{authors.map((a, i) => String(a.authorId) === String(user?.id) ? null : <button key={a.authorId} onClick={() => setSelection({ author: i, story: 0 })}><span className={`penx-story-avatar ${a.stories?.some(s => !s.viewed) ? 'unseen' : ''}`} style={{ '--story-segment': `${360 / Math.max(1, a.stories?.length || 1)}deg` }}>{a.avatarUrl ? <ProtectedImage src={a.avatarUrl} alt="" /> : (a.authorName || '?')[0]}</span><small>{a.authorName}</small></button>)}{authorsMore && <button disabled={authorsBusy} onClick={loadMoreAuthors}>Ещё истории</button>}</div>}
    {draft && <div className="penx-story-overlay"><header><button onClick={() => { setDraft(null); setDescription(''); setError(''); }}>Отмена</button><strong>Новая история</strong><button disabled={busy} onClick={() => setShareOpen(true)}>Далее</button></header><DraftMedia file={draft}/><textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="Описание" /></div>}
    {draft && shareOpen && <StoryShareDialog user={user} profile={profile} palette={palette} busy={busy} onClose={() => setShareOpen(false)} onPublish={publish} />}
    </>}
    {error && <div role="alert" className="penx-story-error" onClick={() => setError('')}>{error}</div>}
    {story && <div className="penx-story-overlay" role="dialog" aria-label="История" onTouchStart={e => { if (e.target.closest('input, textarea, form, header, footer, .penx-story-viewers')) return; suppressClick.current = false; touch.current = e.touches[0].clientX; touchStarted.current = Date.now(); setPaused(true); }} onTouchEnd={e => { if (touch.current === null) return; const delta = e.changedTouches[0].clientX - touch.current; touch.current = null; setPaused(false); if (Math.abs(delta) > 90 || Date.now() - touchStarted.current > 350) { suppressClick.current = true; } if (Math.abs(delta) > 90) { const next = selection.author + (delta < 0 ? 1 : -1); if (next >= 0 && next < authors.length) { viewerStoryRef.current = null; setViewers(null); setSelection({ author: next, story: 0 }); } } }} onTouchCancel={() => { touch.current = null; setPaused(false); }}><div className="penx-story-progress" style={{ animationPlayState: paused || viewers || replyFocused || loadedId !== storyId ? 'paused' : 'running' }}>{author.stories.map((s, index) => <span key={s.id} className={s.id === story.id ? (story.mediaType?.toLowerCase().includes('video') ? 'current' : 'current image-progress') : index < selection.story ? 'completed' : ''} style={s.id === story.id && story.mediaType?.toLowerCase().includes('video') ? { background: `linear-gradient(to right, white ${progress * 100}%, #777 ${progress * 100}%)` } : undefined}/>)}</div><header><span className="penx-story-author">{author.avatarUrl ? <ProtectedImage src={author.avatarUrl} alt="" /> : <b>{(author.authorName || "?")[0]}</b>}{author.authorName}{story.createdAt ? ` · ${new Date(story.createdAt).toLocaleString()}` : ""}</span><button aria-label="Закрыть историю" onClick={() => { viewerStoryRef.current = null; setViewers(null); setSelection(null); if (onCloseViewer) onCloseViewer(); else refresh(); }}>✕</button></header><div className="penx-story-media" onClick={e => { if (suppressClick.current) { suppressClick.current = false; return; } advance(e.clientX < innerWidth / 2 ? -1 : 1); }}><StoryMedia key={story.id} story={story} paused={paused || Boolean(viewers) || replyFocused} onProgress={setProgress} onReady={() => setLoadedId(storyId)} onEnded={() => advance(1)}/>{isVideo && <><button type="button" className="penx-story-tap previous" aria-label="Предыдущая история" onClick={e => { e.stopPropagation(); if (suppressClick.current) { suppressClick.current = false; return; } advance(-1); }}/><button type="button" className="penx-story-tap next" aria-label="Следующая история" onClick={e => { e.stopPropagation(); if (suppressClick.current) { suppressClick.current = false; return; } advance(1); }}/></>}</div><p>{story.description}</p>{String(author.authorId) === String(user?.id) ? <footer><button onClick={() => loadViewers(story.id, true)}>Просмотры {story.viewCount || 0}</button><button onClick={async () => { try { await call(`/api/stories/${story.id}`, { method: 'DELETE' }); setSelection(null); if (onCloseViewer) onCloseViewer(); else refresh(); } catch (e) { setError(e.message); } }}>Удалить</button></footer> : <form onSubmit={async e => { e.preventDefault(); if (!reply.trim()) return; try { await call(`/api/stories/${story.id}/reply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: reply }) }); setReply(''); } catch (err) { setError(err.message); } }}><input placeholder="Ответить на историю" onFocus={() => setReplyFocused(true)} onBlur={() => setReplyFocused(false)} value={reply} onChange={e => setReply(e.target.value)}/><button>Отправить</button></form>}{viewers && <div className="penx-story-viewers"><button onClick={() => { viewerStoryRef.current = null; setViewers(null); }}>Закрыть</button>{viewers.map((v, i) => <p key={v.id || i}>{v.username || v.name}</p>)}{viewersMore && <button disabled={viewersBusy} onClick={() => loadViewers(story.id)}>Загрузить ещё</button>}</div>}</div>}
  </>;
}
function DraftMedia({ file }) { const [url, setUrl] = useState(''); useEffect(() => { const u = URL.createObjectURL(file); queueMicrotask(() => setUrl(u)); return () => URL.revokeObjectURL(u); }, [file]); if (!url) return null; return file.type.startsWith('video/') ? <video src={url} controls playsInline /> : <img src={url} alt="Предпросмотр истории" />; }





