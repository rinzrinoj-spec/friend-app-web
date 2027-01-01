// Microphone recording and notifications in the browser. Used by lib/device_web.dart.
(function () {
  var rec = null, chunks = [], stream = null, t0 = 0, level = 0, ctx = null;
  function b64(buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i += 32768) s += String.fromCharCode.apply(null, a.subarray(i, i + 32768)); return btoa(s); }
  function off() { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; if (ctx) ctx.close().catch(function () {}); ctx = null; }
  window.friendRec = {
    start: async function () {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        var type = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(function (x) { return window.MediaRecorder && MediaRecorder.isTypeSupported(x); });
        if (!type) { off(); return 'unsupported'; }
        rec = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32000 }); chunks = [];
        rec.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
        rec.start(1000); t0 = Date.now(); return 'ok';
      } catch (e) { off(); return 'denied'; }
    },
    stop: function (keep) {
      return new Promise(function (done) {
        var r = rec; rec = null; if (!r) { off(); return done(''); }
        r.onstop = async function () { off(); var b = new Blob(chunks, { type: r.mimeType }); chunks = []; done(keep && b.size ? JSON.stringify({ type: r.mimeType.split(';')[0], ms: Date.now() - t0, data: b64(await b.arrayBuffer()) }) : ''); };
        try { r.stop(); } catch (e) { off(); done(''); }
      });
    }
  };
  function key(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); var b = atob(s + '='.repeat((4 - s.length % 4) % 4)); return Uint8Array.from(b, function (c) { return c.charCodeAt(0); }); }
  var can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  function reg() { return navigator.serviceWorker.register('push-sw.js'); }
  if (can) reg().catch(function () {});
  var pend = null, q = new URLSearchParams(location.search); if (q.get('call') || q.get('chat')) pend = { call: q.get('call') || '', chat: q.get('chat') || '' };
  window.friendPush = {
    opened: null,
    state: function () { return !can ? 'no' : Notification.permission === 'denied' ? 'blocked' : Notification.permission === 'granted' ? 'on' : 'ask'; },
    // Asks for permission if needed and returns this phone's address for notifications.
    on: async function (vapid, ask) {
      if (!can) return ''; if (ask && await Notification.requestPermission() !== 'granted') return ''; if (Notification.permission !== 'granted') return '';
      await reg(); var r = await navigator.serviceWorker.ready, k = key(vapid), s = await r.pushManager.getSubscription();
      if (s && s.options.applicationServerKey && b64(s.options.applicationServerKey) !== btoa(String.fromCharCode.apply(null, k))) { await s.unsubscribe(); s = null; }
      s = s || await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k }); if (ask) r.showNotification('Notifications are on', { body: 'Calls and messages will reach this phone.', tag: 'friend-on', icon: 'icons/Icon-192.png', badge: 'icons/Icon-192.png' }).catch(function () {});
      return JSON.stringify(s.toJSON());
    },
    off: async function () { if (!can) return ''; var r = await navigator.serviceWorker.getRegistration(), s = r && await r.pushManager.getSubscription(); if (!s) return ''; var e = s.endpoint; await s.unsubscribe(); return e; },
    clear: async function (tag) { if (!can) return; var r = await navigator.serviceWorker.getRegistration(); if (r) (await r.getNotifications({ tag: tag })).forEach(function (n) { n.close(); }); },
    badge: function (n) { try { n ? navigator.setAppBadge(n) : navigator.clearAppBadge(); } catch (e) {} },
    home: function (url, key) { if (can && window.caches) caches.open('friend-home').then(function (c) { return c.put('home', new Response(JSON.stringify({ url: url, key: key }))); }).catch(function () {}); },
    take: function () { var p = pend; pend = null; return p ? JSON.stringify(p) : ''; }
  };
  if (can) navigator.serviceWorker.addEventListener('message', function (e) { if (e.data && e.data.open) { pend = { call: e.data.open.call || '', chat: e.data.open.chat || '' }; if (window.friendPush.opened) window.friendPush.opened(); } });
})();
// Choosing, opening and saving documents. Used by lib/files_web.dart.
(function () {
  window.friendFile = {
    pick: function (max) {
      return new Promise(function (done) {
        var i = document.createElement('input'), over = false; i.type = 'file'; i.multiple = true; i.style.display = 'none'; document.body.appendChild(i);
        function end(list) { if (over) return; over = true; i.remove(); done(list); }
        i.onchange = async function () {
          var out = []; for (var f of Array.from(i.files).slice(0, 10)) { var b = null; if (f.size <= max) try { b = await f.arrayBuffer(); } catch (e) {} out.push({ name: f.name, type: f.type || 'application/octet-stream', size: f.size, bytes: b }); }
          end(out);
        };
        i.addEventListener('cancel', function () { end([]); }); i.click();
      });
    },
    small: async function (photo, side) {
      var b = await createImageBitmap(new Blob([photo])), k = Math.min(1, side / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
      c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close(); var f = await new Promise(function (r) { c.toBlob(r, 'image/jpeg', .72); }); return f ? await f.arrayBuffer() : null;
    },
    where: function () {
      return new Promise(function (done) {
        if (!navigator.geolocation) return done('none');
        navigator.geolocation.getCurrentPosition(function (p) { done(p.coords.latitude.toFixed(6) + ',' + p.coords.longitude.toFixed(6)); }, function (e) { done(e.code === 1 ? 'denied' : 'none'); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
      });
    },
    contact: navigator.contacts && navigator.contacts.select ? async function () {
      try { var c = (await navigator.contacts.select(['name', 'tel'], { multiple: false }))[0]; return c ? (c.name && c.name[0] || '') + '\n' + (c.tel && c.tel[0] || '') : ''; } catch (e) { return ''; }
    } : null,
    // With a name the file is saved on the phone; without one the browser shows it.
    open: function (url, name) {
      var a = document.createElement('a'); a.href = name ? url + (url.indexOf('?') < 0 ? '?' : '&') + 'download=' + encodeURIComponent(name) : url; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
    }
  };
})();
