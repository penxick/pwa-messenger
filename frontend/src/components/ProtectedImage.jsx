import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { authFetch } from '../api/api';

export default function ProtectedImage({ src, alt = '', ...props }) {
  const protectedSource = /^\/api\/users\/\d+\/avatar\?v=[a-f0-9]+$/.test(src || '');
  const account = JSON.parse(localStorage.getItem('user') || 'null')?.id;
  const query = useQuery({ queryKey: ['account', String(account), 'avatar', src], enabled: protectedSource,
    staleTime: Infinity, gcTime: 60000,
    queryFn: async ({ signal }) => {
      const response = await authFetch(src, { signal });
      if (!response.ok) throw new Error('Аватар недоступен');
      const blob = await response.blob();
      return new Promise((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(reader.result);
        reader.onerror = reject; reader.readAsDataURL(blob);
      });
    },
  });
  return <img {...props} alt={alt} src={protectedSource ? query.data || undefined : src} />;
}

export function DeferredMedia({ children }) {
  const [element, setElement] = useState(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!element) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: '150px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return <div ref={setElement} style={{ minHeight: 28 }}>{visible ? children : 'Вложение'}</div>;
}
