// Calls straight from phone to phone, for small groups. Each pair of phones finds each other through short notes
// carried by the family's own server. Where the networks do not allow a straight way, which is common between mobile
// networks, sound goes over that server instead (radio.js); pictures need the straight way. Used by voice.js.
(function () {
  var ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  // radio: want(on) asks for the second way, send(piece) uses it.
  // room and my: who is where. send(to, note) and tell() belong to voice.js; an empty "to" means everyone in the room.
  window.friendDirect = function (room, my, send, tell, radio) {
    var peers = {}, session = Math.random().toString(36).slice(2, 12), mic = null, cam = null, open = true, began = Date.now(), hello = 0, hear = true, volume = 1;
    var ctx = null, meter = null, talk = false, quiet = 0, facing = 'user', self = { room: room };
    var bundle = new MediaStream(); // Names the sound and picture of one person as belonging together, which the phone apps want.
    var wave = false, asked = false, calm = 0, ping = 0, ear2 = null, got = 0; // The second way: open, asked for, when last needed.
    function rides(p) { return wave && !p.up && Date.now() - (p.near || 0) < 16000; }
    function riders() { var n = 0; each(function (p) { if (rides(p)) n++; }); return n; }
    function air(a, end) { if (wave) radio.send(JSON.stringify({ f: my, s: session, m: self.mic() ? 1 : 0, a: a || '', o: window.friendRadio.opus ? 1 : 0, e: end ? 1 : 0 })); }
    function fine() { var all = true; each(function (p) { if (rides(p) && !p.opus) all = false; }); return all; }
    function hush() { var n = 0; each(function (p) { if (rides(p) && p.says) n++; }); return n >= 3; } // Three voices at once are plenty, and the server takes only so many pieces.
    function breathe() { // Listens to the microphone only while somebody needs the second way.
      var need = wave && mic && riders() > 0; if (!need && ear2) { ear2(); ear2 = null; }
      if (need && !ear2) { sing(); ear2 = window.friendRadio.listen(ctx, mic, function (a, end) { if (self.mic()) { air(a, end); if (!talk) { talk = true; quiet = 0; tell(); } } }, fine, hush); }
    }
    function sing() { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state !== 'running') ctx.resume().catch(function () {}); }
    function touch() { if (ctx && ctx.state !== 'running') ctx.resume().catch(function () {}); }
    document.addEventListener('pointerup', touch, true);
    function each(f) { Object.keys(peers).forEach(function (k) { f(peers[k]); }); }
    function note(p, d) { d.s = session; d.r = p.s; send(p.id, d); }
    function greet() { hello = Date.now(); send('', { t: 'hello', s: session }); }
    function share() { var d = JSON.stringify({ mic: self.mic(), cam: self.cam(), talk: talk }); each(function (p) { if (p.wire.readyState === 'open') try { p.wire.send(d); } catch (e) {} }); }
    function sound(p) { if (p.voice) p.voice.level(hear ? volume : 0); if (!p.audio) return; p.audio.muted = !hear || volume === 0; try { p.audio.volume = volume; } catch (e) {} }
    function play(p) { if (p.audio) { var x = p.audio.play(); if (x) x.catch(function () {}); } }
    function drop(id) { var p = peers[id]; if (!p) return; delete peers[id]; p.gone = true; clearTimeout(p.t); clearTimeout(p.hush); if (p.voice) p.voice.close(); if (p.audio) { p.audio.srcObject = null; p.audio.remove(); } p.pc.close(); tell(); }
    function peer(id, s) {
      var p = peers[id]; if (p && p.s === s) return p; if (p) drop(id);
      p = peers[id] = { id: id, s: s, lead: my > id, n: 0, tried: 0, down: Date.now(), up: false, early: [], out: [], job: Promise.resolve(), mic: false, cam: false, talk: false };
      var pc = p.pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' });
      p.wire = pc.createDataChannel('state', { negotiated: true, id: 0 });
      p.wire.onopen = share;
      p.wire.onmessage = function (e) { var d = JSON.parse(e.data); p.mic = !!d.mic; p.cam = !!d.cam; p.talk = !!d.talk; tell(); };
      pc.ontrack = function (e) {
        if (e.track.kind === 'audio') {
          var a = p.audio = p.audio || document.createElement('audio'); a.autoplay = true; a.setAttribute('playsinline', ''); a.srcObject = new MediaStream([e.track]); if (!a.parentNode) document.body.appendChild(a); sound(p); play(p);
        } else p.film = picture(e.track);
        tell();
      };
      pc.onicecandidate = function (e) {
        if (!e.candidate || p.gone) return; p.out.push(e.candidate.toJSON());
        if (!p.t) p.t = setTimeout(function () { p.t = 0; if (!p.gone) note(p, { t: 'ice', c: p.out.splice(0) }); }, 150);
      };
      pc.onconnectionstatechange = function () {
        var up = pc.connectionState === 'connected'; if (up === p.up) return;
        p.up = up; p.down = up ? 0 : Date.now(); if (up) { play(p); share(); } tell();
      };
      if (p.lead) { p.a = pc.addTransceiver('audio', { direction: 'sendrecv', streams: [bundle] }); p.v = pc.addTransceiver('video', { direction: 'sendrecv', streams: [bundle] }); fill(p); }
      return p;
    }
    function picture(track) { return { attach: function (v) { v.srcObject = new MediaStream([track]); var x = v.play(); if (x) x.catch(function () {}); }, detach: function (v) { v.srcObject = null; } }; }
    function fill(p) { return Promise.all([p.a && p.a.sender.replaceTrack(mic), p.v && p.v.sender.replaceTrack(cam)]).catch(function () {}); }
    async function offer(p) {
      p.tried = Date.now(); p.n++;
      await p.pc.setLocalDescription(await p.pc.createOffer({ iceRestart: p.n > 1 }));
      if (!p.gone) note(p, { t: 'offer', n: p.n, d: p.pc.localDescription.sdp });
    }
    async function late(p) { var c = p.early.splice(0); for (var i = 0; i < c.length; i++) await p.pc.addIceCandidate(c[i]).catch(function () {}); }
    async function take(p, d) {
      if (p.gone) return;
      if (d.t === 'hello' || d.t === 'hi') { if (p.lead && !p.up && Date.now() - p.tried > 1500) await offer(p); return; }
      if (d.t === 'offer' && !p.lead) {
        await p.pc.setRemoteDescription({ type: 'offer', sdp: d.d });
        if (!p.a) p.pc.getTransceivers().forEach(function (t) { t.direction = 'sendrecv'; if (t.sender.setStreams) t.sender.setStreams(bundle); if (t.receiver.track.kind === 'audio') p.a = t; else p.v = t; });
        await fill(p); await p.pc.setLocalDescription(await p.pc.createAnswer()); p.tried = Date.now();
        if (!p.gone) note(p, { t: 'answer', n: d.n, d: p.pc.localDescription.sdp }); await late(p);
      } else if (d.t === 'answer' && p.lead && d.n === p.n && p.pc.signalingState === 'have-local-offer') { await p.pc.setRemoteDescription({ type: 'answer', sdp: d.d }); await late(p); }
      else if (d.t === 'ice') { p.early = p.early.concat(d.c); if (p.pc.remoteDescription) await late(p); }
    }
    self.note = function (from, d) {
      if (!open || !d || !d.s || from === my) return;
      if (d.t === 'bye') { if (peers[from] && peers[from].s === d.s) drop(from); return; }
      if (d.r && d.r !== session) return; // Meant for an earlier visit to this room.
      var p = peer(from, d.s); if (d.t === 'hello') note(p, { t: 'hi' });
      p.job = p.job.then(function () { return take(p, d); }).catch(function (e) { self.trouble = String(e); });
    };
    self.gone = drop;
    self.radio = function (on) { wave = on; each(function (p) { p.near = 0; }); if (on) { ping = Date.now(); air(); } breathe(); tell(); };
    self.hear = function (json) {
      var d = JSON.parse(json), p = peers[d.f]; if (!open || !p || p.s !== d.s) return; var first = !rides(p); p.near = Date.now(); p.hismic = !!d.m; p.opus = !!d.o;
      if (first) { air(); breathe(); tell(); } else if (!d.a) tell();
      if (!d.a || p.up) return; sing(); if (!p.voice) { p.voice = window.friendRadio.speaker(ctx); sound(p); }
      p.voice.play(d.a, !!d.e); got++; var was = p.says; p.says = true; clearTimeout(p.hush); p.hush = setTimeout(function () { p.says = false; tell(); }, 700); if (!was) tell();
    };
    var tick = setInterval(function () {
      var now = Date.now();
      each(function (p) {
        if (p.up) return;
        if (now - p.down > 5000 && now - p.tried > (rides(p) ? 45000 : p.n > 8 ? 20000 : 6000)) { p.tried = now; if (p.lead) p.job = p.job.then(function () { if (!p.gone && !p.up) return offer(p); }).catch(function () {}); else note(p, { t: 'hello' }); }
      });
      var short = false; each(function (p) { if (!p.up && now - p.down > 2500) short = true; }); if (short) calm = now;
      if (radio && short !== asked && (short || now - calm > 10000)) { asked = short; radio.want(short); }
      if (wave && now - ping > 5000) { ping = now; air(); } breathe();
      if (now - hello > (now - began < 15000 ? 4000 : 30000)) greet(); // Again now and then, in case a note was lost.
    }, 1000);
    function listen() {
      try {
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); ctx.resume().catch(function () {});
        if (meter) meter.src.disconnect(); if (!mic) return;
        var a = ctx.createAnalyser(); a.fftSize = 512; var src = ctx.createMediaStreamSource(new MediaStream([mic])); src.connect(a); meter = { src: src, a: a, data: new Float32Array(512) };
      } catch (e) { meter = null; }
    }
    var ear = setInterval(function () {
      if (!meter || !meter.a.getFloatTimeDomainData) return; meter.a.getFloatTimeDomainData(meter.data); var sum = 0; for (var i = 0; i < 512; i++) sum += meter.data[i] * meter.data[i];
      if (self.mic() && Math.sqrt(sum / 512) > .015) quiet = 0; else quiet++; var t = quiet < 4; if (t !== talk) { talk = t; share(); tell(); }
    }, 150);
    self.mic = function () { return !!mic && mic.enabled && mic.readyState === 'live'; };
    self.cam = function () { return !!cam && cam.readyState === 'live'; };
    self.setMic = async function (on) {
      if (on && (!mic || mic.readyState !== 'live')) {
        var s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        if (!open) return s.getTracks().forEach(function (t) { t.stop(); });
        mic = s.getAudioTracks()[0]; if (ear2) { ear2(); ear2 = null; } listen(); each(fill); breathe();
      }
      if (mic) mic.enabled = on; share(); air();
    };
    async function shoot() {
      var s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } } });
      if (!open) return s.getTracks().forEach(function (t) { t.stop(); }); cam = s.getVideoTracks()[0]; self.own = picture(cam);
    }
    self.setCam = async function (on) { if (cam) cam.stop(); cam = null; self.own = null; try { if (on) await shoot(); } finally { each(fill); share(); } };
    self.flip = async function (side) { facing = side; await self.setCam(true); };
    self.films = function () { var a = []; each(function (p) { if (p.up && p.cam && p.film) a.push(p.film); }); return a; };
    self.people = function () { var a = [{ id: my, speaking: talk && self.mic(), mic: self.mic(), cam: self.cam() }]; each(function (p) { if (p.up) a.push({ id: p.id, speaking: p.talk && p.mic, mic: p.mic, cam: p.cam }); else if (rides(p)) a.push({ id: p.id, speaking: !!p.says, mic: !!p.hismic, cam: false }); }); return a; };
    self.soundOnly = function () { var n = 0; each(function (p) { if (p.up) n++; }); return n === 0 && riders() > 0; };
    self.linked = function () { var n = 0, up = 0; each(function (p) { n++; if (p.up) up++; }); return up > 0 || riders() > 0 || (n === 0 && room.indexOf('table-') === 0); };
    self.setHear = function (on) { hear = on; each(sound); };
    self.setVolume = function (v) { volume = v; each(sound); };
    self.wake = function () { if (ctx) ctx.resume().catch(function () {}); each(play); if (mic && mic.enabled && mic.readyState !== 'live') self.setMic(true).then(tell, function () {}); };
    self.heard = async function () { var n = 0; for (var k in peers) (await peers[k].pc.getStats()).forEach(function (x) { if (x.type === 'inbound-rtp' && x.kind === 'audio') n += x.packetsReceived || 0; }); return n + got * 12; };
    self.pieces = function () { return got; };
    self.look = function () { var a = []; each(function (p) { a.push([p.id.slice(0, 4), p.lead, p.n, p.up, p.pc.connectionState, p.pc.iceConnectionState, p.pc.signalingState, rides(p) ? 'over the server' : '']); }); return JSON.stringify([a, self.trouble]); };
    self.close = function () {
      if (!open) return; send('', { t: 'bye', s: session }); open = false; clearInterval(tick); clearInterval(ear); document.removeEventListener('pointerup', touch, true); wave = false; if (ear2) ear2(); ear2 = null;
      Object.keys(peers).forEach(drop); if (mic) mic.stop(); if (cam) cam.stop(); mic = cam = null; if (ctx) ctx.close().catch(function () {});
    };
    greet();
    return self;
  };
})();
