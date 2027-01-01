// Voice at the card table and calls. Straight from phone to phone (direct.js), or on top of LiveKit's open-source
// browser library when the family has its own call server. Used by lib/voice_web.dart.
(function () {
  var room = null, line = null, loading = null, turn = 0, stage = null, facing = 'user';
  var me = window.friendVoice = { state: 'off', error: '', mic: false, cam: false, hear: true, volume: 1, changed: null, send: null, want: null, air: null };
  function tell() { draw(); if (me.changed) me.changed(); }
  function load() {
    return loading = loading || new Promise(function (ok, no) {
      if (window.LivekitClient) return ok();
      var s = document.createElement('script'); s.src = 'livekit.js'; s.onload = ok; s.onerror = function () { loading = null; no(new Error('load')); }; document.head.appendChild(s);
    });
  }
  function apply(p) {
    p.audioTrackPublications.forEach(function (t) { if (t.isSubscribed !== me.hear) t.setSubscribed(me.hear); });
    try { p.setVolume(me.volume); } catch (e) {}
  }
  function all(f) { if (room) room.remoteParticipants.forEach(f); }
  // Lays the pictures out in the page element the app gives us: others fill it, one's own sits in the corner.
  function draw() {
    if (!stage) return; var L = window.LivekitClient, others = [];
    if (line) others = line.films(); if (room) room.remoteParticipants.forEach(function (p) { p.videoTrackPublications.forEach(function (t) { if (t.track && !t.isMuted) others.push(t.track); }); });
    var own = line ? line.own : null; if (room) room.localParticipant.videoTrackPublications.forEach(function (t) { if (t.track && !t.isMuted) own = t.track; });
    var want = others.concat(own ? [own] : []);
    Array.from(stage.children).forEach(function (v) { if (want.indexOf(v._track) < 0) { v._track.detach(v); v.remove(); } });
    var big = others.length || 1, cols = big > 2 ? 2 : 1, rows = Math.ceil(big / cols);
    want.forEach(function (t) {
      var v = Array.from(stage.children).find(function (x) { return x._track === t; });
      if (!v) { v = document.createElement('video'); v._track = t; v.autoplay = true; v.playsInline = true; v.muted = true; v.setAttribute('playsinline', ''); stage.appendChild(v); t.attach(v); }
      var i = others.indexOf(t), mine = i < 0, corner = mine && others.length > 0;
      v.style.cssText = 'position:absolute;object-fit:cover;background:#111;' + (corner ? 'right:12px;top:12px;width:27%;aspect-ratio:3/4;border-radius:14px;z-index:2;box-shadow:0 4px 16px rgba(0,0,0,.5);' : 'left:' + (mine ? 0 : (i % cols) * 100 / cols) + '%;top:' + (mine ? 0 : Math.floor(i / cols) * 100 / rows) + '%;width:' + 100 / cols + '%;height:' + 100 / rows + '%;') + (mine && facing === 'user' ? 'transform:scaleX(-1);' : '');
    });
  }
  me.stage = function (el) { stage = el; if (el) { el.style.position = 'relative'; el.style.overflow = 'hidden'; el.style.background = '#111'; el.style.width = '100%'; el.style.height = '100%'; } draw(); };
  me.json = function () {
    var people = line ? line.people() : [];
    if (room && me.state !== 'off') {
      [room.localParticipant].concat(Array.from(room.remoteParticipants.values())).forEach(function (p) {
        if (p.identity) people.push({ id: p.identity, speaking: p.isSpeaking && p.isMicrophoneEnabled, mic: p.isMicrophoneEnabled, cam: p.isCameraEnabled });
      });
    }
    return JSON.stringify({ state: me.state, error: me.error, mic: me.mic, cam: me.cam, hear: me.hear, volume: me.volume, linked: line ? line.linked() : true, soundOnly: line ? line.soundOnly() : false, people: people });
  };
  function clear() { if (room) { var old = room; room = null; old.disconnect(); } if (line) { var was = line; line = null; was.close(); } }
  me.direct = async function (where, my, video) {
    ++turn; clear(); me.error = '';
    var d = line = window.friendDirect(where, my, function (to, note) { if (me.send) me.send(where, to, JSON.stringify(note)); }, function () { if (d === line) tell(); }, { want: function (on) { if (me.want) me.want(where, on); }, send: function (piece) { if (me.air) me.air(where, piece); } });
    d.setHear(me.hear); d.setVolume(me.volume); me.state = 'on'; tell();
    await me.setMic(true); if (video && d === line) await me.setCam(true);
  };
  me.note = function (where, from, json) { if (line && line.room === where) line.note(from, JSON.parse(json)); };
  me.radio = function (where, on) { if (line && line.room === where) line.radio(on); };
  me.radioIn = function (where, json) { if (line && line.room === where) line.hear(json); };
  me.gone = function (where, id) { if (line && line.room === where) line.gone(id); };
  me.join = async function (url, token, video) {
    var mine = ++turn; clear();
    me.state = 'joining'; me.error = ''; tell();
    try {
      await load(); if (mine !== turn) return;
      var L = window.LivekitClient, E = L.RoomEvent, r = room = new L.Room({ webAudioMix: true, audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      [E.ActiveSpeakersChanged, E.TrackMuted, E.TrackUnmuted, E.ParticipantDisconnected, E.LocalTrackPublished, E.LocalTrackUnpublished, E.TrackUnpublished].forEach(function (e) { r.on(e, tell); });
      r.on(E.ParticipantConnected, function (p) { apply(p); tell(); });
      r.on(E.TrackPublished, function (_, p) { apply(p); tell(); });
      r.on(E.TrackSubscribed, function (t, _, p) { if (t.kind === 'audio') t.attach(); apply(p); tell(); });
      r.on(E.TrackUnsubscribed, function (t) { if (t.kind === 'audio') t.detach().forEach(function (e) { e.remove(); }); tell(); });
      r.on(E.Reconnecting, function () { if (r === room) { me.state = 'joining'; tell(); } });
      r.on(E.Reconnected, function () { if (r === room) { me.state = 'on'; tell(); } });
      r.on(E.Disconnected, function () { if (r === room) { room = null; me.state = 'lost'; me.mic = false; me.cam = false; tell(); } });
      await r.connect(url, token); if (mine !== turn) return r.disconnect();
      r.startAudio().catch(function () {});
      all(apply); me.state = 'on'; tell();
      await me.setMic(true); if (video && r === room) await me.setCam(true);
    } catch (e) { if (mine === turn) { room = null; me.state = 'lost'; me.error = 'connect'; tell(); } }
  };
  me.setMic = async function (on) {
    if (line) { var d = line; try { await d.setMic(on); me.error = ''; } catch (e) { me.error = 'mic'; } if (d === line) { me.mic = d.mic(); tell(); } return; }
    if (!room) return;
    try { await room.localParticipant.setMicrophoneEnabled(on); me.mic = on; me.error = ''; } catch (e) { me.mic = false; me.error = 'mic'; }
    tell();
  };
  me.setCam = async function (on) {
    if (line) { var d = line; try { await d.setCam(on); } catch (e) { me.error = 'cam'; } if (d === line) { me.cam = d.cam(); tell(); } return; }
    if (!room) return;
    try { await room.localParticipant.setCameraEnabled(on, { facingMode: facing, resolution: { width: 640, height: 480, frameRate: 24 } }); me.cam = on; } catch (e) { me.cam = false; me.error = 'cam'; }
    tell();
  };
  me.flip = async function () {
    if (!(room || line) || !me.cam) return; facing = facing === 'user' ? 'environment' : 'user';
    if (line) { try { await line.flip(facing); } catch (e) {} if (line) me.cam = line.cam(); return tell(); }
    var pub = Array.from(room.localParticipant.videoTrackPublications.values())[0]; try { if (pub && pub.track) await pub.track.restartTrack({ facingMode: facing }); } catch (e) {} if (stage) Array.from(stage.children).forEach(function (v) { v.remove(); }); tell();
  };
  me.setHear = function (on) { me.hear = on; if (line) line.setHear(on); all(apply); tell(); };
  me.setVolume = function (v) { me.volume = v; if (line) line.setVolume(v); all(apply); tell(); };
  // How much sound has really arrived; used by the automatic check.
  me.heard = async function () {
    var n = 0; if (line) return line.heard(); if (!room) return n;
    for (var p of room.remoteParticipants.values()) for (var t of p.audioTrackPublications.values()) { var r = t.track && await t.track.getRTCStatsReport(); if (r) r.forEach(function (x) { if (x.type === 'inbound-rtp') n += x.packetsReceived || 0; }); }
    return n;
  };
  me.pieces = function () { return line ? line.pieces() : 0; };
  me.look = function () { return line ? line.look() : ''; };
  me.leave = function () { turn++; clear(); me.state = 'off'; me.mic = false; me.cam = false; facing = 'user'; me.error = ''; tell(); };
  document.addEventListener('visibilitychange', function () { if (!document.hidden && line) line.wake(); if (!document.hidden && room) room.startAudio().catch(function () {}); });
})();
