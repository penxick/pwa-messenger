import { authFetch } from './api';

function decodeBase64Url(value) {
  const base64 = (value + '='.repeat((4 - value.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

export function supportedPush() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
}

async function api(path, options = {}) {
  const r = await authFetch('/api/push' + path, options);
  if (!r.ok) {
    let error;
    try { error = (await r.json()).message; } catch { /* response may be HTML */ }
    throw new Error(error || `Ошибка уведомлений: ${r.status}`);
  }
  return r.json();
}

export async function pushEnabled() {
  if (!supportedPush()) return false;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return Notification.permission === 'granted' && Boolean(await reg?.pushManager.getSubscription());
}

export async function enablePush() {
  if (!supportedPush()) throw new Error('Push-уведомления не поддерживаются этим браузером.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Разреши уведомления в настройках браузера.');
  const { publicKey } = await api('/public-key');
  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: decodeBase64Url(publicKey)
  });
  await api('/subscribe', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(subscription.toJSON())
  });
  return true;
}

export async function disablePush() {
  if (!supportedPush()) return;
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  try { await api('/unsubscribe', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: sub.endpoint }), signal: AbortSignal.timeout(5000)
  }); } finally { await sub.unsubscribe(); }
}
