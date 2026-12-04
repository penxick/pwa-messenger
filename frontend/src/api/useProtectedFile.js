import { useCallback, useEffect, useState } from 'react';
import { downloadProtectedFile } from './api';
import { blobPool } from './blobPool';

export function useProtectedFile(source, active = true, chatId, loader = downloadProtectedFile) {
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);
  const account = JSON.parse(localStorage.getItem('user') || 'null')?.id;
  const key = JSON.stringify([String(account), String(chatId), source]);
  const retry = useCallback(() => {
    blobPool.invalidate(candidate => candidate === key);
    setRevision(value => value + 1);
  }, [key]);
  useEffect(() => {
    if (!source || !active) return;
    const lifetime = new AbortController();
    const lease = blobPool.acquire(key, signal => loader(source, { signal }));
    lease.promise.then(url => {
      if (!lifetime.signal.aborted) setResult({ key, revision, signal: lifetime.signal, url });
    }).catch(error => {
      if (!lifetime.signal.aborted) setResult({ key, revision, signal: lifetime.signal, error: error.message });
    });
    return () => { lifetime.abort(); lease.release(); };
  }, [source, active, key, loader, revision]);
  return active && result?.key === key && result.revision === revision && !result.signal.aborted
    ? { ...result, retry } : { url: null, error: null, retry };
}
