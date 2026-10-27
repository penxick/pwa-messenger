// Кеш только в памяти текущей вкладки. Не содержит паролей или JWT.
const users = new Map();
// A small, per-account disk cache: show previous conversations immediately on PWA relaunch.
const CACHE_PREFIX = "penx_visible_cache_v2_";
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
function readDisk(id, type) {
  if (!id) return null;
  try {
    const value = JSON.parse(localStorage.getItem(`${CACHE_PREFIX}${id}_${type}`) || "null");
    if (!value || Date.now() - value.time > MAX_AGE) return null;
    return value.data;
  } catch { return null; }
}
function writeDisk(id, type, data) {
  if (!id) return;
  try { localStorage.setItem(`${CACHE_PREFIX}${id}_${type}`, JSON.stringify({ time: Date.now(), data })); }
  catch { /* Quota/storage disabled: the in-memory cache still works. */ }
}
export function getCachedMessages(userId, chatId) {
  if (!userId || !chatId) return null;
  return readDisk(userId, `messages_${chatId}`);
}
export function cacheMessages(userId, chatId, messages) {
  if (!userId || !chatId || !Array.isArray(messages)) return;
  // Save just a bounded recent window; messages remain authoritative on the server.
  const recent = messages.slice(-100);
  if (JSON.stringify(recent).length < 650000) writeDisk(userId, `messages_${chatId}`, recent);
}


function entry(userId) {
  const key = String(userId);
  if (!users.has(key)) users.set(key, { chats: readDisk(key, "chats"), profile: readDisk(key, "profile"), online: {}, chatsTime: 0, profileTime: 0 });
  return users.get(key);
}

export function getCachedChats(userId) {
  return userId ? entry(userId).chats : null;
}
export function cacheChats(userId, chats) {
  if (!userId || !Array.isArray(chats)) return;
  const state = entry(userId);
  state.chats = chats;
  // Avoid persisting heavy base64 avatars repeatedly or leaking other account's cache.
  const compact = chats.map(chat => ({ ...chat, otherUser: chat.otherUser ? {
    ...chat.otherUser,
    avatarUrl: (chat.otherUser.avatarUrl || "").length > 90000 ? null : chat.otherUser.avatarUrl,
  } : null }));
  writeDisk(userId, "chats", compact);
  state.chatsTime = Date.now();
}
export function chatsCacheFresh(userId, maxAgeMs = 5000) {
  return Boolean(userId && entry(userId).chats && Date.now() - entry(userId).chatsTime < maxAgeMs);
}
export function getCachedProfile(userId) {
  return userId ? entry(userId).profile : null;
}
export function cacheProfile(userId, profile) {
  if (!userId || !profile) return;
  const state = entry(userId);
  state.profile = profile;
  if (JSON.stringify(profile).length < 100000) writeDisk(userId, "profile", profile);
  state.profileTime = Date.now();
}
export function profileCacheFresh(userId, maxAgeMs = 120000) {
  return Boolean(userId && entry(userId).profile && Date.now() - entry(userId).profileTime < maxAgeMs);
}
export function getCachedPresence(userId) {
  return userId ? entry(userId).online : {};
}
export function cachePresence(userId, value) {
  if (userId) entry(userId).online = value;
}
export function clearSessionCache() {
  users.clear();
  try { for (const key of Object.keys(localStorage)) if (key.startsWith(CACHE_PREFIX)) localStorage.removeItem(key); } catch { /* ignore */ }
}

export function clearCachedMessages(userId, chatId) {
  if (!userId || !chatId) return;
  try { localStorage.removeItem(`${CACHE_PREFIX}${userId}_messages_${chatId}`); } catch { /* storage disabled */ }
}
