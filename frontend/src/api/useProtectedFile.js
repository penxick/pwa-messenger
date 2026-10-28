import { useEffect, useState } from 'react';
import { downloadProtectedFile } from './api';
import { blobPool } from './blobPool';

export function useProtectedFile(source, active = true) {
  const [result, setResult] = useState(null);
  const account = JSON.parse(localStorage.getItem('user') || 'null')?.id;
  useEffect(() => {
    if (!source || !active) return;
    let disposed = false;
    const lease = blobPool.acquire(JSON.stringify([account, source]), signal => downloadProtectedFile(source, { signal }));
    lease.promise.then(url => {
      if (!disposed) setResult({ source, url });
    }).catch(error => {
      if (!disposed) setResult({ source, error: error.message });
    });
    return () => { disposed = true; lease.release(); };
  }, [source, active, account]);
  return active && result?.source === source ? result : { url: null, error: null };
}
