import { clearSessionCache } from './sessionCache.js';
import { blobPool } from './blobPool.js';

const listeners = new Set();
let controller = new AbortController();
let token = localStorage.getItem('authToken');

function notify() {
  controller.abort();
  controller = new AbortController();
  token = localStorage.getItem('authToken');
  for (const listener of listeners) listener();
}

function clearPrivateStorage() {
  blobPool.clear();
  clearSessionCache();
  for (const storage of [localStorage, sessionStorage]) {
    for (const key of Object.keys(storage)) {
      if (key.startsWith('penx-chat-info-') || key.startsWith('penx_search_recent_')) storage.removeItem(key);
    }
  }
}

export function startSession(user, nextToken) {
  clearPrivateStorage();
  localStorage.setItem('user', JSON.stringify(user));
  localStorage.setItem('authToken', nextToken);
  notify();
}

export function endSession() {
  localStorage.removeItem('authToken');
  localStorage.removeItem('user');
  clearPrivateStorage();
  notify();
}

export function subscribeSession(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const sessionSnapshot = () => localStorage.getItem('authToken');
export const sessionSignal = () => controller.signal;

window.addEventListener('storage', event => {
  if ((event.key === 'authToken' || event.key === null) && token !== sessionSnapshot()) {
    clearPrivateStorage();
    notify();
  }
});
