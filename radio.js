// The second way for voices: when two phones cannot reach each other straight, sound travels in small packed pieces
// over the family's own server. Used by direct.js.
(function () {
  var RATE = 12000, SPAN = .3, PACKETS = 15; // Seconds of sound in each piece, in steps of 20 thousandths.
  var STEP = [7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767];
  var MOVE = [-1, -1, -1, -1, 2, 4, 6, 8];
  function clip(v, a, b) { return v < a ? a : v > b ? b : v; }
  // IMA ADPCM, four bits for each sample; every piece carries its own starting point, so a lost one harms nothing else.
  function pack(f, st) {
    var n = f.length, out = new Uint8Array(4 + n / 2), p = st.p, i = st.i; out[0] = p & 255; out[1] = (p >> 8) & 255; out[2] = i;
    for (var k = 0; k < n; k++) {
      var s = STEP[i], d = clip(Math.round(f[k] * 32767), -32768, 32767) - p, c = 0, q = s >> 3;
      if (d < 0) { c = 8; d = -d; } if (d >= s) { c |= 4; d -= s; q += s; } if (d >= s >> 1) { c |= 2; d -= s >> 1; q += s >> 1; } if (d >= s >> 2) { c |= 1; q += s >> 2; }
      p = clip(c & 8 ? p - q : p + q, -32768, 32767); i = clip(i + MOVE[c & 7], 0, 88); out[4 + (k >> 1)] |= k & 1 ? c << 4 : c;
    }
    st.p = p; st.i = i; return out;
  }
  function unpack(b) {
    var p = b[0] | b[1] << 8, i = clip(b[2], 0, 88), n = (b.length - 4) * 2, f = new Float32Array(n); if (p > 32767) p -= 65536;
    for (var k = 0; k < n; k++) {
      var c = k & 1 ? b[4 + (k >> 1)] >> 4 : b[4 + (k >> 1)] & 15, s = STEP[i], q = s >> 3; if (c & 4) q += s; if (c & 2) q += s >> 1; if (c & 1) q += s >> 2;
      p = clip(c & 8 ? p - q : p + q, -32768, 32767); i = clip(i + MOVE[c & 7], 0, 88); f[k] = p / 32768;
    }
    return f;
  }
  function text(b) { var s = ''; for (var i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s); }
  function bytes(s) { var t = atob(s), b = new Uint8Array(t.length); for (var i = 0; i < b.length; i++) b[i] = t.charCodeAt(i); return b; }
  // Ear: hands the microphone's sound over. Mouth: plays one person without seams. It keeps a little sound in hand for a
  // network that stutters, more when it has run dry before, and fades instead of clicking when nothing is left.
  var WORKLET = '(' + function () {
    registerProcessor('friend-ear', class extends AudioWorkletProcessor {
      constructor() { super(); this.b = new Float32Array(1024); this.n = 0; }
      process(i) { const c = i[0][0]; if (c) { this.b.set(c, this.n); this.n += c.length; if (this.n >= 1024) { this.port.postMessage(this.b.slice()); this.n = 0; } } return true; }
    });
    registerProcessor('friend-mouth', class extends AudioWorkletProcessor {
      constructor() {
        super(); this.rate = 48000; this.size = 1 << 18; this.b = new Float32Array(this.size); this.r = 0; this.w = 0; this.on = false; this.g = 0; this.hold = .52; this.ended = true; this.dry = 0; this.last = 0; this.dries = 0; this.calm = 0; this.open = true;
        this.port.onmessage = (e) => {
          const d = e.data; if (d.close) { this.open = false; return; }
          if (d.rate !== this.rate) { this.rate = d.rate; this.r = this.w = 0; this.on = false; }
          if (d.f) {
            if (!this.on && !this.ended && this.dry && currentTime - this.dry < .8) { this.hold = Math.min(1.1, this.hold * 1.35); this.dries++; this.calm = currentTime; }
            this.dry = 0; this.ended = false; if (this.w === this.r) { this.r = this.w = 0; }
            if (this.w - this.r > this.rate * 3) { this.r = this.w - this.rate * this.hold; this.g = 0; }
            if (this.w + d.f.length + 8 > this.size) { const k = Math.floor(this.r); this.b.copyWithin(0, k, this.w); this.w -= k; this.r -= k; }
            this.b.set(d.f, this.w); this.w += d.f.length;
          }
          if (d.end) this.ended = true;
          if (!this.on && (this.w - this.r >= this.rate * this.hold || (this.ended && this.w > this.r))) this.on = true;
        };
      }
      process(_, out) {
        const o = out[0][0]; if (currentTime - this.calm > 20) { this.calm = currentTime; this.hold = Math.max(.45, this.hold * .9); }
        if (!this.on) { for (let i = 0; i < o.length; i++) { this.last *= .97; o[i] = this.last; } return this.open; }
        const spare = (this.w - this.r) / this.rate - this.hold - .1, step = this.rate / sampleRate * (spare > .25 ? 1.035 : 1), fade = 1 / (sampleRate * .006), b = this.b;
        for (let i = 0; i < o.length; i++) {
          const k = Math.floor(this.r), left = this.w - this.r;
          if (left < 3) { this.on = false; this.g = 0; this.r = this.w; if (!this.ended) this.dry = currentTime; for (; i < o.length; i++) { this.last *= .97; o[i] = this.last; } break; }
          const t = this.r - k, a = b[k > 0 ? k - 1 : 0], c = b[k], d = b[k + 1], e = b[k + 2]; // Smooth curve through four points.
          let v = c + t * .5 * (d - a + t * (2 * a - 5 * c + 4 * d - e + t * (3 * (c - d) + e - a)));
          this.g = Math.min(1, this.g + fade); if (left < this.rate * .006) v *= left / (this.rate * .006);
          this.last = o[i] = v * this.g; this.r += step;
        }
        return this.open;
      }
    });
  } + ')()';
  function ready(ctx) {
    if (!ctx.audioWorklet || !window.AudioWorkletNode) return Promise.reject(new Error('old browser'));
    return ctx.friendParts = ctx.friendParts || ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })));
  }
  // Opus, the sound format of today's call apps, where every phone in the room has it; the simple packing otherwise.
  var OPUS = { codec: 'opus', sampleRate: 48000, numberOfChannels: 1, bitrate: 26000, opus: { application: 'voip', frameDuration: 20000, format: 'opus' } }, PLAIN = { codec: 'opus', sampleRate: 48000, numberOfChannels: 1 };
  var api = window.friendRadio = { pack: pack, unpack: unpack, opus: false };
  if (window.AudioEncoder && window.AudioDecoder && window.AudioData) Promise.all([AudioEncoder.isConfigSupported(OPUS), AudioDecoder.isConfigSupported(PLAIN)]).then(function (r) { api.opus = r[0].supported && r[1].supported; }).catch(function () {});
  // Changes the speed of sound that comes in parts, without a seam between them.
  function changer(from, to, give) {
    var step = from / to, at = 0, last = 0;
    return function (c) { var out = new Float32Array(Math.ceil(c.length / step) + 2), n = 0; for (; at < c.length; at += step) { var k = Math.floor(at), x = k ? c[k - 1] : last; out[n++] = step === 1 ? c[k] : x + (c[k] - x) * (at - k); } at -= c.length; last = c[c.length - 1]; give(out.subarray(0, n)); };
  }
  /** Listens to a microphone track. Gives piece(text, end) whenever somebody speaks; fine() says whether everyone takes Opus, hush() whether enough others speak already. */
  api.listen = function (ctx, track, piece, fine, hush) {
    var open = true, src = ctx.createMediaStreamSource(new MediaStream([track])), cut = ctx.createBiquadFilter(), node = null, mute = ctx.createGain(), FRAME = Math.round(48000 * SPAN);
    cut.type = 'highpass'; cut.frequency.value = 90; mute.gain.value = 0; src.connect(cut);
    var buf = new Float32Array(FRAME), n = 0, tail = 0, before = null, past = [], st = { p: 0, i: 0 }, low = [0, 0, 0, 0], enc = null, packets = [], due = [], clock = 0;
    var take = changer(ctx.sampleRate, 48000, function (c) { for (var i = 0; i < c.length;) { var k = Math.min(c.length - i, FRAME - n); buf.set(c.subarray(i, i + k), n); n += k; i += k; if (n === FRAME) { n = 0; var f = buf; buf = new Float32Array(FRAME); frame(f); } } });
    function encoder() {
      if (enc && enc.state === 'configured') return enc; packets = []; due = [];
      enc = new AudioEncoder({ output: function (c) { var b = new Uint8Array(c.byteLength); c.copyTo(b); packets.push(b); if (packets.length >= PACKETS && due.length) bundle(); }, error: function () { enc = null; } }); enc.configure(OPUS); return enc;
    }
    function bundle() { var p = packets.splice(0, PACKETS), size = 1; p.forEach(function (x) { size += 2 + x.length; }); var b = new Uint8Array(size), at = 1; b[0] = 1; p.forEach(function (x) { b[at] = x.length & 255; b[at + 1] = x.length >> 8; b.set(x, at + 2); at += 2 + x.length; }); var end = due.shift(); if (open) piece('#' + text(b), end); }
    function send(f, end) {
      if (fine() && api.opus) { var e = encoder(); due.push(end); e.encode(new AudioData({ format: 'f32', sampleRate: 48000, numberOfFrames: FRAME, numberOfChannels: 1, timestamp: clock, data: f })); clock += SPAN * 1e6; return; }
      var s = new Float32Array(FRAME / 4); // One in four, after taking away what 12000 samples a second cannot hold.
      for (var i = 0; i < FRAME; i++) { var v = f[i]; for (var j = 0; j < 4; j++) v = low[j] += .42 * (v - low[j]); if (i % 4 === 3) s[i >> 2] = v; }
      piece(text(pack(s, st)), end);
    }
    function frame(f) {
      if (!open) return; var top = 0, W = FRAME / 12; for (var k = 0; k < 12; k++) { var s = 0; for (var j = k * W; j < (k + 1) * W; j++) s += f[j] * f[j]; top = Math.max(top, Math.sqrt(s / W)); }
      past.push(top); if (past.length > 30) past.shift(); var floor = past.slice().sort(function (x, y) { return x - y; })[Math.floor(past.length * .2)];
      var loud = top > Math.max(.01, past.length < 8 ? 0 : Math.min(.05, floor * 2));
      if (loud && !tail && hush && hush()) loud = false;
      if (loud) { if (!tail && before) send(before, false); tail = 2; }
      if (tail) { tail--; send(f, tail === 0); before = null; } else before = f; // The piece before the first word comes along, so no word is cut.
    }
    function old() { node = ctx.createScriptProcessor(2048, 1, 1); node.onaudioprocess = function (e) { take(new Float32Array(e.inputBuffer.getChannelData(0))); }; join(); }
    function join() { cut.connect(node); node.connect(mute); mute.connect(ctx.destination); }
    ready(ctx).then(function () { if (!open) return; node = new AudioWorkletNode(ctx, 'friend-ear'); node.port.onmessage = function (e) { take(e.data); }; join(); }).catch(function () { if (open) old(); });
    return function () { open = false; [src, cut, node, mute].forEach(function (x) { if (x) x.disconnect(); }); if (enc && enc.state !== 'closed') enc.close(); };
  };
  /** Plays the pieces of one person as one unbroken sound. */
  api.speaker = function (ctx, to) {
    var gain = ctx.createGain(), mouth = null, wait = [], next = 0, dec = null, clock = 0, open = true; gain.connect(to || ctx.destination);
    ready(ctx).then(function () { if (!open) return; mouth = new AudioWorkletNode(ctx, 'friend-mouth', { numberOfInputs: 0, outputChannelCount: [1] }); mouth.connect(gain); wait.splice(0).forEach(function (m) { mouth.port.postMessage(m); }); }).catch(function () { mouth = false; wait.splice(0).forEach(simple); });
    function say(m) { if (mouth) mouth.port.postMessage(m); else if (mouth === false) simple(m); else wait.push(m); }
    function simple(m) { if (!m.f) return; var b = ctx.createBuffer(1, m.f.length, m.rate), now = ctx.currentTime; b.getChannelData(0).set(m.f); if (next > now + 1.5) return; if (next < now + .02) next = now + .45; var x = ctx.createBufferSource(); x.buffer = b; x.connect(gain); x.start(next); next += b.duration; }
    function decoder() {
      if (dec && dec.state === 'configured') return dec;
      dec = new AudioDecoder({ output: function (a) { var f = new Float32Array(a.numberOfFrames); a.copyTo(f, { planeIndex: 0, format: 'f32-planar' }); say({ f: f, rate: a.sampleRate }); a.close(); }, error: function () { dec = null; } }); dec.configure(PLAIN); return dec;
    }
    return {
      level: function (v) { gain.gain.value = v; },
      play: function (s, end) {
        if (s[0] !== '#') { say({ f: unpack(bytes(s)), rate: RATE, end: end }); return; }
        if (!window.AudioDecoder) return; var b = bytes(s.slice(1)), at = 1, d = decoder(); for (; at + 2 <= b.length;) { var n = b[at] | b[at + 1] << 8; d.decode(new EncodedAudioChunk({ type: 'key', timestamp: clock, duration: 20000, data: b.subarray(at + 2, at + 2 + n) })); clock += 20000; at += 2 + n; }
        if (end) d.flush().then(function () { say({ end: true, rate: 48000 }); }, function () {});
      },
      close: function () { open = false; if (mouth) { mouth.port.postMessage({ close: true }); mouth.disconnect(); } gain.disconnect(); if (dec && dec.state !== 'closed') dec.close(); }
    };
  };
})();
