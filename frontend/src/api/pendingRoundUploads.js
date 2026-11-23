import { useSyncExternalStore } from 'react';
import { uploadAttachment } from './api';
import { createRoundPoster } from './mediaPoster';
import { createRequestId } from './requestId';
import { sessionSignal, subscribeSession } from './session';

// Local pending messages are deliberately separate from server history and its cursors.
const queues = new Map();
const listeners = new Set();
const attempts = new Map();
const empty = Object.freeze([]);
const scopeKey = (userId, chatId) => `${String(userId)}:${String(chatId)}`;

function publish() {
  for (const listener of listeners) listener();
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function update(scope, id, transform) {
  const queue = queues.get(scope);
  if (!queue?.some(item => item.id === id)) return false;
  const next = queue.map(item => item.id === id ? transform(item) : item);
  queues.set(scope, next);
  publish();
  return true;
}

function release(item) {
  URL.revokeObjectURL(item.url);
  if (item.posterUrl) URL.revokeObjectURL(item.posterUrl);
}

function remove(scope, id) {
  const queue = queues.get(scope);
  const item = queue?.find(entry => entry.id === id);
  if (!item) return;
  attempts.delete(id);
  release(item);
  const next = queue.filter(entry => entry.id !== id);
  if (next.length) queues.set(scope, next);
  else queues.delete(scope);
  publish();
}

subscribeSession(() => {
  for (const queue of queues.values()) for (const item of queue) release(item);
  queues.clear();
  attempts.clear();
  publish();
});

export function usePendingRoundUploads(userId, chatId) {
  const scope = scopeKey(userId, chatId);
  return useSyncExternalStore(subscribe, () => queues.get(scope) || empty, () => empty);
}

async function upload(scope, item) {
  const lifetime = sessionSignal();
  const attempt = Symbol('round upload');
  attempts.set(item.id, attempt);
  const isCurrent = () => !lifetime.aborted && attempts.get(item.id) === attempt;
  try {
    const poster = item.trim ? await createRoundPoster(item.file, { at: item.trim.start + Math.min(0.1, (item.trim.end - item.trim.start) / 4) })
      : (await item.posterPromise) || await createRoundPoster(item.file);
    if (!isCurrent()) return;
    if (poster) {
      const posterUrl = URL.createObjectURL(poster);
      if (!update(scope, item.id, current => {
        if (current.posterUrl) URL.revokeObjectURL(current.posterUrl);
        return { ...current, posterUrl };
      })) URL.revokeObjectURL(posterUrl);
    }
    if (!isCurrent()) return;
    const sent = await uploadAttachment(Number(item.chatId), item.userId, item.file, item.replyId,
      { poster, duration: item.duration, trim: item.trim });
    if (!isCurrent()) return;
    try { item.onSent(sent, item.observedRevision); }
    finally { remove(scope, item.id); }
  } catch (error) {
    if (!isCurrent()) return;
    attempts.delete(item.id);
    update(scope, item.id, current => ({ ...current, status: 'failed', error: error.message || 'Не удалось отправить видеосообщение' }));
  }
}

export function sendPendingRound({ userId, chatId, draft, replyId, observedRevision, onSent }) {
  const scope = scopeKey(userId, chatId);
  const item = {
    id: createRequestId(), userId, chatId, file: draft.file, url: URL.createObjectURL(draft.file),
    posterPromise: draft.posterPromise, duration: draft.trim ? Math.max(1, Math.ceil(draft.trim.end - draft.trim.start)) : draft.duration,
    trim: draft.trim, replyId, observedRevision, onSent,
    createdAt: new Date().toISOString(), status: 'uploading', posterUrl: null, error: '',
  };
  queues.set(scope, [...(queues.get(scope) || empty), item]);
  publish();
  void upload(scope, item);
}

export function retryPendingRound(userId, chatId, id) {
  const scope = scopeKey(userId, chatId);
  const item = queues.get(scope)?.find(entry => entry.id === id);
  if (!item || item.status !== 'failed' || attempts.has(id)) return;
  update(scope, id, current => ({ ...current, status: 'uploading', error: '' }));
  void upload(scope, item);
}

export function removeFailedPendingRound(userId, chatId, id) {
  const scope = scopeKey(userId, chatId);
  const item = queues.get(scope)?.find(entry => entry.id === id);
  if (item?.status === 'failed') remove(scope, id);
}
