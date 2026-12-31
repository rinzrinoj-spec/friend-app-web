// Shows notifications while Friend App is closed, and opens the right chat or call when one is tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch (_) {}
  if (navigator.setAppBadge && d.badge) navigator.setAppBadge(d.badge).catch(() => {});
  e.waitUntil(self.registration.showNotification(d.title || 'Friend App', {
    body: d.body || '', tag: d.tag || 'friend', renotify: true, icon: d.icon || 'icons/Icon-192.png', silent: !!d.silent, badge: 'icons/Icon-192.png',
    vibrate: d.silent ? undefined : d.call ? [500, 250, 500, 250, 500, 250, 500] : [180], requireInteraction: !!d.call, data: { chat: d.chat, call: d.call },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close(); const d = e.notification.data || {};
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (all[0]) { all[0].postMessage({ open: d }); return all[0].focus(); }
    return self.clients.openWindow('./?' + (d.call ? 'call=' + d.call : 'chat=' + (d.chat || '')));
  })());
});
