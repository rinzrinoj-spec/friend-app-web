// Shows notifications while Friend App is closed, and opens the right chat or call when one is tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch (_) {}
  if (navigator.setAppBadge && d.badge) navigator.setAppBadge(d.badge).catch(() => {});
  const at = Date.now();
  // The second tick: this phone has the message, even though the app is closed.
  const got = async () => {
    if (!d.chat || d.call) return; const c = await caches.open('friend-home'), r = await c.match('home'), s = await self.registration.pushManager.getSubscription(); if (!r || !s) return; const h = await r.json();
    await fetch(h.url + '/rest/v1/rpc/push_got', { method: 'POST', headers: { 'content-type': 'application/json', apikey: h.key }, body: JSON.stringify({ p_endpoint: s.endpoint, p_chat: d.chat }) });
  };
  e.waitUntil(got().catch(() => {}));
  e.waitUntil((async () => {
    // A message in the same chat, such as the missed call, ends the ringing.
    if (!d.call) for (const n of await self.registration.getNotifications()) if (n.data && n.data.call && n.data.chat === d.chat) n.close();
    await self.registration.showNotification(d.title || 'Friend App', {
    body: d.body || '', tag: d.tag || 'friend', renotify: true, icon: d.icon || 'icons/Icon-192.png', silent: !!d.silent, badge: 'icons/Icon-192.png',
    vibrate: d.silent ? undefined : d.call ? [900, 400, 900, 400, 900, 400, 900, 400, 900] : [180], requireInteraction: !!d.call, data: { chat: d.chat, call: d.call, at },
    });
    // The server rings every few seconds while the call lasts. When that stops, so does the notification.
    if (d.call) { await new Promise((r) => setTimeout(r, 14000)); for (const n of await self.registration.getNotifications({ tag: d.tag })) if (n.data && n.data.at === at) n.close(); }
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close(); const d = e.notification.data || {};
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (all[0]) { all[0].postMessage({ open: d }); return all[0].focus(); }
    return self.clients.openWindow('./?' + (d.call ? 'call=' + d.call : 'chat=' + (d.chat || '')));
  })());
});
