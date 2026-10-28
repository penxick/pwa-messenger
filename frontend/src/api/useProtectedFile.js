import { useEffect, useState } from 'react';
import { downloadProtectedFile } from './api';

export function useProtectedFile(source, active = true) {
  const [result, setResult] = useState(null);
  const url = result?.source === source ? result.url : null;
  useEffect(() => {
    if (!source || !active || url) return;
    const controller = new AbortController();
    let disposed = false;
    downloadProtectedFile(source, { signal: controller.signal }).then(blob => {
      if (disposed) return;
      setResult({ source, url: URL.createObjectURL(blob) });
    }).catch(error => {
      if (!disposed) setResult({ source, error: error.message });
    });
    return () => { disposed = true; controller.abort(); };
  }, [source, active, url]);
  useEffect(() => {
    if (!result?.url) return;
    return () => URL.revokeObjectURL(result.url);
  }, [result]);
  return { url, error: result?.source === source ? result.error : null };
}
