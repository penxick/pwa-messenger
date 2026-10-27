self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = data.title || 'PenxMessenger';
  const target = data.url && /^\/chats\/\d+$/.test(data.url) ? data.url : '/chats';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Don't notify if this conversation is currently in foreground.
    if (windows.some(c => c.visibilityState === 'visible' && new URL(c.url).pathname === target)) return;
    await self.registration.showNotification(title, {
      body: data.body || 'Новое сообщение',
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      tag: 'penx-chat-' + (data.chatId || ''),
      data: { url: target },
      renotify: true
    });
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const path = event.notification.data?.url || '/chats';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        await client.navigate(path);
        return client.focus();
      }
    }
    return self.clients.openWindow(path);
  })());
});
