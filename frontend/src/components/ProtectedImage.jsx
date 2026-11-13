import { useCallback, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { authFetch } from '../api/api';
import { sessionSignal } from '../api/session';

export default function ProtectedImage({ src, alt = '', ref, ...props }) {
  const protectedSource = /^\/api\/users\/\d+\/avatar\?v=[a-f0-9]+(?:&preview=true)?$/.test(src || '');
  const [element, setElement] = useState(null);
  const [nearViewport, setNearViewport] = useState(false);
  const canObserve = typeof IntersectionObserver === 'function';
  const imageRef = useCallback(node => {
    setElement(node);
    if (typeof ref === 'function') return ref(node);
    else if (ref) ref.current = node;
  }, [ref]);
  useEffect(() => {
    if (!protectedSource || !element || !canObserve) return;
    let root = element.parentElement;
    while (root && !['auto', 'scroll'].includes(getComputedStyle(root).overflowY)) root = root.parentElement;
    const observer = new IntersectionObserver(entries => {
      setNearViewport(entries.some(entry => entry.isIntersecting));
    }, { root, rootMargin: '150px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [protectedSource, element, canObserve]);
  const account = JSON.parse(localStorage.getItem('user') || 'null')?.id;
  const query = useQuery({ queryKey: ['account', String(account), 'avatar', src], enabled: protectedSource && (!canObserve || nearViewport),
    staleTime: Infinity, gcTime: 60000,
    queryFn: async ({ signal }) => {
      const avatarSession = sessionSignal();
      const response = await authFetch(src, { signal });
      if (!response.ok) throw new Error('Аватар недоступен');
      const blob = await response.blob();
      if (signal.aborted || avatarSession.aborted) throw new DOMException('Session changed', 'AbortError');
      return new Promise((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => {
          if (signal.aborted || avatarSession.aborted) reject(new DOMException('Session changed', 'AbortError'));
          else resolve(reader.result);
        };
        reader.onerror = reject; reader.readAsDataURL(blob);
      });
    },
  });
  return <img {...props} ref={imageRef} alt={alt} src={protectedSource ? query.data || undefined : src} />;
}

export function DeferredMedia({ children, releaseOffscreen = false }) {
  const [element, setElement] = useState(null);
  const [visible, setVisible] = useState(false);
  const [height, setHeight] = useState(28);
  useEffect(() => {
    if (!element) return;
    let root = element.parentElement;
    while (root && !['auto', 'scroll'].includes(getComputedStyle(root).overflowY)) root = root.parentElement;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); if (!releaseOffscreen) observer.disconnect(); }
    }, { root, rootMargin: '150px' });
    observer.observe(element);
    const eviction = releaseOffscreen ? new IntersectionObserver(entries => {
      if (entries.every(entry => !entry.isIntersecting)) {
        setHeight(Math.max(28, element.getBoundingClientRect().height));
        setVisible(false);
      }
    }, { root, rootMargin: '1000px' }) : null;
    eviction?.observe(element);
    return () => { observer.disconnect(); eviction?.disconnect(); };
  }, [element, releaseOffscreen]);
  return <div ref={setElement} style={{ minHeight: visible ? 28 : height }}>{visible ? children : 'Вложение'}</div>;
}
