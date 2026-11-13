import { useEffect, useState } from 'react';
import { downloadProtectedFile } from './api';
import { blobPool } from './blobPool';

export function useProtectedFile(source, active = true, chatId, loader = downloadProtectedFile) {
  const [result, setResult] = useState(null);
  const account = JSON.parse(localStorage.getItem('user') || 'null')?.id;
  const key = JSON.stringify([String(account), String(chatId), source]);
  useEffect(() => {
    if (!source || !active) return;
    const lifetime = new AbortController();
    const lease = blobPool.acquire(key, signal => loader(source, { signal }));
    lease.promise.then(url => {
      if (!lifetime.signal.aborted) setResult({ key, signal: lifetime.signal, url });
    }).catch(error => {
      if (!lifetime.signal.aborted) setResult({ key, signal: lifetime.signal, error: error.message });
    });
    return () => { lifetime.abort(); lease.release(); };
  }, [source, active, key, loader]);
  return active && result?.key === key && !result.signal.aborted ? result : { url: null, error: null };
}
