// The second way for voices: when two phones cannot reach each other straight, sound travels in small packed pieces
// over the family's own server. Used by direct.js.
(function () {
  var RATE = 12000, FRAME = 3000; // A quarter of a second in each piece.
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
  var WORKLET = 'registerProcessor("friend-ear",class extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(1024);this.n=0}process(i){const c=i[0][0];if(c){this.b.set(c,this.n);this.n+=c.length;if(this.n>=1024){this.port.postMessage(this.b.slice());this.n=0}}return true}})';
  window.friendRadio = { pack: pack, unpack: unpack,
    /** Listens to a microphone track and gives a packed piece whenever somebody speaks. */
    listen: function (ctx, track, piece) {
      var open = true, src = ctx.createMediaStreamSource(new MediaStream([track])), a = ctx.createBiquadFilter(), b = ctx.createBiquadFilter(), node = null, mute = ctx.createGain();
      a.type = b.type = 'lowpass'; a.frequency.value = b.frequency.value = 5200; mute.gain.value = 0; src.connect(a); a.connect(b);
      var step = ctx.sampleRate / RATE, at = 0, last = 0, buf = new Float32Array(FRAME), n = 0, st = { p: 0, i: 0 }, floor = .004, tail = 0, before = null;
      function take(c) {
        if (!open) return;
        for (; at < c.length; at += step) { var k = Math.floor(at), x = k ? c[k - 1] : last; buf[n++] = x + (c[k] - x) * (at - k); if (n === FRAME) { n = 0; frame(buf); buf = new Float32Array(FRAME); } }
        at -= c.length; last = c[c.length - 1];
      }
      function frame(f) {
        var top = 0; for (var k = 0; k < FRAME; k += 300) { var s = 0; for (var j = k; j < k + 300; j++) s += f[j] * f[j]; top = Math.max(top, Math.sqrt(s / 300)); }
        floor = top < floor ? top * .5 + floor * .5 : Math.min(.02, floor * 1.03 + .00002);
        if (top > Math.max(.008, floor * 2.2)) { if (!tail && before) piece(text(pack(before, st))); tail = 4; }
        if (tail) { tail--; piece(text(pack(f, st))); before = null; } else before = f; // The piece before the first word comes along, so no word is cut.
      }
      function old() { node = ctx.createScriptProcessor(2048, 1, 1); node.onaudioprocess = function (e) { take(e.inputBuffer.getChannelData(0)); }; b.connect(node); node.connect(mute); mute.connect(ctx.destination); }
      if (ctx.audioWorklet && window.AudioWorkletNode) {
        var url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
        (ctx.friendEar = ctx.friendEar || ctx.audioWorklet.addModule(url)).then(function () { if (!open) return; node = new AudioWorkletNode(ctx, 'friend-ear'); node.port.onmessage = function (e) { take(e.data); }; b.connect(node); node.connect(mute); mute.connect(ctx.destination); }).catch(function () { if (open) old(); });
      } else old();
      return function () { open = false; [src, a, b, node, mute].forEach(function (x) { if (x) x.disconnect(); }); };
    },
    /** Plays the pieces of one person, one after the other. */
    speaker: function (ctx) {
      var gain = ctx.createGain(), soft = ctx.createBiquadFilter(), next = 0; soft.type = 'lowpass'; soft.frequency.value = 5600; soft.connect(gain); gain.connect(ctx.destination);
      return {
        level: function (v) { gain.gain.value = v; },
        play: function (s) {
          var f = unpack(bytes(s)), b = ctx.createBuffer(1, f.length * 2, RATE * 2), d = b.getChannelData(0), now = ctx.currentTime;
          for (var k = 0; k < f.length; k++) { d[2 * k] = f[k]; d[2 * k + 1] = (f[k] + (k + 1 < f.length ? f[k + 1] : f[k])) / 2; }
          if (next > now + 1.2) return; // Too far behind: leave a piece out and catch up.
          if (next < now + .02) next = now + .18; var x = ctx.createBufferSource(); x.buffer = b; x.connect(soft); x.start(next); next += b.duration;
        },
        close: function () { soft.disconnect(); gain.disconnect(); }
      };
    }
  };
})();
