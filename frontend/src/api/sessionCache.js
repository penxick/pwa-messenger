import { queryClient, accountKey } from './queryClient.js';
import { blobPool } from './blobPool.js';
import { readDisk, writeDisk, removeDisk } from './diskCache.js';
// A small, per-account disk cache: show previous conversations immediately on PWA relaunch.
const CACHE_PREFIX = "penx_visible_cache_v2_";
export function getCachedMessages(userId, chatId) {
  if (!userId || !chatId) return null;
  return readDisk(userId, `messages_${chatId}`);
}
export function seedCachedHistory(userId, chatId) {
  if (!userId || !chatId) return;
  const key = accountKey(userId, 'history', chatId);
  // Existing empty/error/denied queries are authoritative; never revive them from disk.
  if (queryClient.getQueryState(key) !== undefined) return;
  const items = getCachedMessages(userId, chatId);
  // Avoid initialData: Query retains it in resetState even after remote revocation.
  if (items) queryClient.setQueryData(key, { items, initialized: false }, { updatedAt: 0 });
}
export function cacheMessages(userId, chatId, messages) {
  if (!userId || !chatId || !Array.isArray(messages)) return;
  // Save just a bounded recent window; messages remain authoritative on the server.
  const recent = messages.slice(-100);
  if (JSON.stringify(recent).length < 650000) writeDisk(userId, `messages_${chatId}`, recent);
  else removeDisk(userId, `messages_${chatId}`);
}


export function getCachedChats(userId) {
  return userId ? queryClient.getQueryData(accountKey(userId, 'chats')) ?? readDisk(userId, 'chats') : null;
}
export function cacheChats(userId, chats) {
  if (!userId || !Array.isArray(chats)) return;
  queryClient.setQueryData(accountKey(userId, 'chats'), chats);
  // Avoid persisting heavy base64 avatars repeatedly or leaking other account's cache.
  const compact = chats.map(chat => ({ ...chat, otherUser: chat.otherUser ? {
    ...chat.otherUser,
    avatarUrl: (chat.otherUser.avatarUrl || "").length > 90000 ? null : chat.otherUser.avatarUrl,
  } : null }));
  writeDisk(userId, "chats", compact);
}
export function chatsCacheFresh(userId, maxAgeMs = 5000) {
  return Boolean(userId && Date.now() - (queryClient.getQueryState(accountKey(userId, 'chats'))?.dataUpdatedAt || 0) < maxAgeMs);
}
export function getCachedProfile(userId) {
  return userId ? queryClient.getQueryData(accountKey(userId, 'profile')) ?? readDisk(userId, 'profile') : null;
}
export function cacheProfile(userId, profile) {
  if (!userId || !profile) return;
  queryClient.setQueryData(accountKey(userId, 'profile'), profile);
  if (JSON.stringify(profile).length < 100000) writeDisk(userId, "profile", profile);
  else removeDisk(userId, 'profile');
}
export function profileCacheFresh(userId, maxAgeMs = 120000) {
  return Boolean(userId && Date.now() - (queryClient.getQueryState(accountKey(userId, 'profile'))?.dataUpdatedAt || 0) < maxAgeMs);
}
export function getCachedPresence(userId) {
  return userId ? queryClient.getQueryData(accountKey(userId, 'presence')) || {} : {};
}
export function cachePresence(userId, value) {
  if (userId) queryClient.setQueryData(accountKey(userId, 'presence'), value);
}
export function clearSessionCache() {
  queryClient.clear();
  try { for (const key of Object.keys(localStorage)) if (key.startsWith(CACHE_PREFIX)) localStorage.removeItem(key); } catch { /* ignore */ }
}

export function clearCachedMessages(userId, chatId) {
  if (!userId || !chatId) return;
  blobPool.invalidate(key => {
    const [account, chat] = JSON.parse(key);
    return account === String(userId) && chat === String(chatId);
  });
  try { localStorage.removeItem(`${CACHE_PREFIX}${userId}_messages_${chatId}`); } catch { /* storage disabled */ }
}

export async function purgeDeletedChat(userId, chatId) {
  const matches = query => query.queryKey[0] === 'account' && query.queryKey[1] === String(userId)
    && ['history', 'materials'].includes(query.queryKey[2]) && String(query.queryKey[3]) === String(chatId);
  await queryClient.cancelQueries({ predicate: matches });
  queryClient.removeQueries({ predicate: query => matches(query) && (query.queryKey[2] === 'materials' || query.queryKey.length > 4) });
  queryClient.setQueryData(accountKey(userId, 'history', chatId), { items: [], initialized: false, hasOlder: false });
  clearCachedMessages(userId, chatId);
}

export async function purgeClearedMaterials(userId, chatId, clearedThrough) {
  if (!userId || !chatId || !Number.isFinite(clearedThrough) || clearedThrough <= 0) return;
  const matches = query => query.queryKey[0] === 'account' && String(query.queryKey[1]) === String(userId)
    && query.queryKey[2] === 'materials' && String(query.queryKey[3]) === String(chatId)
    && Number(query.queryKey[5] || 0) < clearedThrough;
  await queryClient.cancelQueries({ predicate: matches });
  queryClient.removeQueries({ predicate: matches });
}

export async function denyCachedChat(userId, chatId) {
  await purgeDeletedChat(userId, chatId);
  queryClient.setQueryData(accountKey(userId, 'history', chatId), {
    items: [], initialized: false, hasOlder: false, accessDenied: true,
  });
}
