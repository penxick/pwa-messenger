import { useMemo, useSyncExternalStore } from 'react';

const subscribe = listener => {
  const events = ['storage', 'penx-theme-change', 'penx-chat-theme-change'];
  events.forEach(event => window.addEventListener(event, listener));
  return () => events.forEach(event => window.removeEventListener(event, listener));
};
export function useSavedTheme(reader, key = 'appTheme') {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key));
  return useMemo(() => { void raw; return reader(); }, [raw, reader]);
}
