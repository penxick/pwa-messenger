import { useEffect, useState } from 'react';
import { authFetch } from '../api/api';
import Stories from './Stories';

export default function StoryReply({ id, user }) {
  const [reference, setReference] = useState(null);
  const [thumbnail, setThumbnail] = useState('');
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    const abort = new AbortController(); let url;
    authFetch(`/api/stories/${id}/reference`, { signal: abort.signal }).then(r => r.ok ? r.json() : { available: false }).then(async data => {
      if (abort.signal.aborted) return;
      setReference(data);
      if (!data.available) return;
      const response = await authFetch(`/api/stories/${id}/thumbnail`, { signal: abort.signal });
      if (!response.ok) { if (!abort.signal.aborted) setReference({ available: false }); return; }
      const blob = await response.blob();
      if (!abort.signal.aborted) { url = URL.createObjectURL(blob); setThumbnail(url); }
    }).catch(() => { if (!abort.signal.aborted) setReference({ available: false }); });
    return () => { abort.abort(); if (url) URL.revokeObjectURL(url); };
  }, [id]);
  async function open() {
    try {
      const response = await authFetch(`/api/stories/${id}/reference`);
      const data = response.ok ? await response.json() : { available: false };
      setReference(data);
      if (data.available) setOpened(true);
    } catch { setReference({ available: false }); }
  }
  if (!reference) return null;
  if (!reference.available) return <div className="penx-reply-link">История недоступна</div>;
  return <><button type="button" className="penx-reply-link" onClick={open} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
    {thumbnail && <img src={thumbnail} alt="" style={{ width: 38, height: 42, objectFit: 'cover', borderRadius: 5 }} />}
    <span><strong>Ответ на историю</strong><br />{reference.authorName}</span>
  </button>{opened && <Stories user={user} initialReference={{ ...reference, storyId: id }} onCloseViewer={() => setOpened(false)} />}</>;
}
