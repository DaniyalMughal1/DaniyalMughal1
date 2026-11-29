/*!
 * Ambient mode for the halftone × ASCII banner: the README loop.
 *
 * GitHub can't run the cursor effect, so the README banner breathes on its own instead:
 *   - typography: the ASCII rows under the solid letters keep evolving. Each glyph swaps
 *     character on its own schedule (cross-fading), flickers a little, sometimes fades out
 *     and back; now and then a small cluster dissolves and rebuilds; a few specks drift down
 *     and vanish. The solid upper half, the pixel grid and the tiny glyph rows never move.
 *   - background: the clouds' tone shifts a few pixels under a fixed halftone screen (so dots
 *     change size rather than slide, like a print), individual dots breathe, the sun's
 *     reflection glints, and the horizon glow drifts. Ruins, hills, foreground, subtitle and
 *     logos are untouched.
 *
 * Every motion is a periodic function of time with period T (the loop length): integer
 * cycles per loop for every oscillator, circular schedules for every event. Frame T is
 * therefore identical to frame 0 and the loop has no seam.
 *
 * Needs banner.js. Used by tools/capture.html; the interactive page doesn't load it.
 *   banner.ambientInit('balanced', 16);  banner.ambientFrame(t);
 */
(function (root) {
  'use strict';
  var HB = root.HalftoneBanner, B = HB.Banner, U = HB.util;
  var W = HB.W, H = HB.H, TAU = Math.PI * 2;
  var smoothstep = U.smoothstep, lerp = U.lerp;

  // three intensities. intervals in seconds, distances in design px (the banner is 2000 wide;
  // on a GitHub profile 1 design px ≈ 0.42 css px)
  var PRESETS = {
    subtle: {
      switchShare: 0.32, interval: [1.0, 2.5], fade: 0.42, flicker: 0.06, gapShare: 0.025,
      clusters: 2, clusterRadius: [12, 18], particles: 12, drift: [6, 12],
      strayFlicker: 0.18,
      cloud: 2.2, twinkle: 0.07, ripple: 0.5, glint: 0.05, haze: 0.018
    },
    balanced: {
      switchShare: 0.62, interval: [0.55, 2.2], fade: 0.32, flicker: 0.12, gapShare: 0.06,
      clusters: 4, clusterRadius: [14, 22], particles: 30, drift: [8, 18],
      strayFlicker: 0.3,
      cloud: 3.6, twinkle: 0.13, ripple: 0.9, glint: 0.1, haze: 0.035
    },
    expressive: {
      switchShare: 0.82, interval: [0.3, 1.8], fade: 0.24, flicker: 0.17, gapShare: 0.1,
      clusters: 7, clusterRadius: [16, 28], particles: 60, drift: [10, 26],
      strayFlicker: 0.42,
      cloud: 5.2, twinkle: 0.19, ripple: 1.4, glint: 0.16, haze: 0.05
    }
  };

  // the ambient character set, by weight class (mostly the plain ASCII set)
  var POOLS = {
    dense: '#%@0x*#%@8&',
    mid: '+=*x/\\1:;%',
    light: '.:;-\'=+.:',
    speck: '.:\'.·'
  };

  function hash(a, b) { var x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); }
  var cmod = function (a, T) { a %= T; return a < 0 ? a + T : a; };   // circular time
  var ease = function (u) { return u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u); };

  // ---- background ----------------------------------------------------------------------
  function boxBlur(src, w, h, r, out) {           // one separable box pass, in place via tmp
    var tmp = new Float32Array(src.length), n = 2 * r + 1, x, y, acc, i;
    for (y = 0; y < h; y++) {
      acc = 0; var row = y * w;
      for (x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
      for (x = 0; x < w; x++) {
        tmp[row + x] = acc / n;
        acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
      }
    }
    for (x = 0; x < w; x++) {
      acc = 0;
      for (y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (y = 0; y < h; y++) {
        out[y * w + x] = acc / n;
        acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    return out;
  }
  function blur3(src, w, h, r) { var a = boxBlur(src, w, h, r, new Float32Array(src.length)); a = boxBlur(a, w, h, r, a.slice()); return boxBlur(a, w, h, r, a.slice()); }
  // piecewise-linear polyline y(x)
  function poly(pts, x) {
    for (var i = 1; i < pts.length; i++) if (x <= pts[i][0]) {
      var a = pts[i - 1], b = pts[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
    }
    return pts[pts.length - 1][1];
  }
  // the horizon / skyline: sky is above it (design px, traced on the plate)
  var SKYLINE = [[0, 486], [130, 486], [250, 486], [330, 538], [600, 556], [1000, 552], [1300, 534],
                 [1580, 528], [1690, 448], [1745, 418], [1850, 418], [1905, 452], [2000, 436]];

  B.prototype.ambientBackground = function () {
    var s = this.scale, w = this.el.width, h = this.el.height;
    var c = U.canvas(w, h).getContext('2d', { willReadFrequently: true });
    c.drawImage(this.plate, 0, 0, w, h);
    var px = c.getImageData(0, 0, w, h).data, n = w * h;
    var ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    for (var i = 0; i < n; i++) { ch[0][i] = px[i * 4]; ch[1][i] = px[i * 4 + 1]; ch[2][i] = px[i * 4 + 2]; }
    var r = Math.max(1, Math.round(2 * s));
    var low = ch.map(function (a) { return blur3(a, w, h, r); });
    // where the clouds, sea and glint are is read off the ungraded plate (maskPlate), so the
    // motion stays where it was whatever the grade does to brightness
    var mp = px;
    if (this.maskPlate) {
      var mc = U.canvas(w, h).getContext('2d', { willReadFrequently: true });
      mc.drawImage(this.maskPlate, 0, 0, w, h); mp = mc.getImageData(0, 0, w, h).data;
    }
    var lumLow = new Float32Array(n), ml = new Float32Array(n);
    for (i = 0; i < n; i++) ml[i] = 0.3 * mp[i * 4] + 0.59 * mp[i * 4 + 1] + 0.11 * mp[i * 4 + 2];
    lumLow = blur3(ml, w, h, r);
    var lumWide = blur3(lumLow, w, h, Math.max(2, Math.round(6 * s)));
    // masks
    var cloud = new Float32Array(n), water = new Float32Array(n), glint = new Float32Array(n),
        haze = new Float32Array(n), sky = new Float32Array(n);
    for (var y = 0; y < h; y++) {
      var Y = y / s;
      for (var x = 0; x < w; x++) {
        var X = x / s, k = y * w + x;
        var skyl = poly(SKYLINE, X);
        var sk = smoothstep(skyl + 6, skyl - 10, Y);                       // 1 above the skyline
        // the sky right behind the subtitle and logos stays perfectly calm
        sk *= 1 - smoothstep(-28, 0, Math.min(X - 690, 1310 - X, Y - 368, 524 - Y));
        sky[k] = sk;
        cloud[k] = sk * smoothstep(62, 125, lumWide[k]) * smoothstep(525, 470, Y);
        var left = 330 + (Y - 560) * 1.2, right = 1600 - (Y - 560) * 2.8;
        var wa = smoothstep(584, 596, Y) * smoothstep(left, left + 18, X) * smoothstep(right, right - 24, X);
        water[k] = wa;
        glint[k] = wa * smoothstep(95, 175, lumLow[k]);
        haze[k] = sk * smoothstep(470, 530, Y) * smoothstep(320, 420, X) * smoothstep(1650, 1450, X) *
                  smoothstep(70, 120, lumLow[k]);
      }
    }
    // pixels that ever change (everything else is copied from the plate once)
    var active = [];
    for (i = 0; i < n; i++) if (sky[i] > 0.01 || water[i] > 0.01) active.push(i);
    // per 3 px halftone cell: an integer number of breaths per loop and a phase
    var cs = Math.max(1, Math.round(3 * s)), cw = Math.ceil(w / cs), chh = Math.ceil(h / cs);
    var cellN = new Uint8Array(cw * chh), cellP = new Float32Array(cw * chh);
    for (i = 0; i < cellN.length; i++) { cellN[i] = 1 + Math.floor(hash(i, 3) * 3); cellP[i] = hash(i, 7) * TAU; }
    this.bg = {
      w: w, h: h, base: px, low: low, grain: ch.map(function (a, j) { var g = new Float32Array(n); for (var q = 0; q < n; q++) g[q] = a[q] - low[j][q]; return g; }),
      cloud: cloud, water: water, glint: glint, haze: haze, sky: sky,
      active: Int32Array.from(active), cs: cs, cw: cw, cellN: cellN, cellP: cellP, cellV: new Float32Array(cw * chh),
      img: c.createImageData(w, h)
    };
    this.bg.img.data.set(px);
  };

  B.prototype.ambientBackgroundFrame = function (t) {
    var g = this.bg, P = this.ambient.p, T = this.ambient.T, s = this.scale, w = g.w, h = g.h;
    var th = TAU * t / T, out = g.img.data, low = g.low, gr = g.grain;
    var i, k;
    for (i = 0; i < g.cellV.length; i++) g.cellV[i] = Math.sin(g.cellN[i] * th + g.cellP[i]);
    var A = g.active, cs = g.cs, cw = g.cw;
    var cloudA = P.cloud * s, rippleA = P.ripple * s;
    for (var q = 0; q < A.length; q++) {
      k = A[q];
      var x = k % w, y = (k / w) | 0, X = x / s, Y = y / s;
      var mc = g.cloud[k], mw = g.water[k], dx = 0, dy = 0;
      if (mc > 0.002) {             // clouds: the tone moves a little, unevenly, under a fixed screen
        dx += cloudA * mc * (0.7 * Math.sin(th + 0.0021 * X + 0.0037 * Y) + 0.3 * Math.sin(2 * th + 0.005 * X - 0.002 * Y + 1.7));
        dy += 0.35 * cloudA * mc * Math.sin(th + 0.003 * X + 1.3);
      }
      if (mw > 0.002) dx += rippleA * mw * Math.sin(TAU * Y / 6.5 + 3 * th + 0.012 * X);   // water ripples
      var l0, l1, l2;
      if (dx !== 0 || dy !== 0) {   // bilinear sample of the low-pass tone at the displaced point
        var sx = Math.min(w - 2, Math.max(0, x - dx)), sy = Math.min(h - 2, Math.max(0, y - dy));
        var ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, j = iy * w + ix;
        var a00 = (1 - fx) * (1 - fy), a10 = fx * (1 - fy), a01 = (1 - fx) * fy, a11 = fx * fy;
        l0 = low[0][j] * a00 + low[0][j + 1] * a10 + low[0][j + w] * a01 + low[0][j + w + 1] * a11;
        l1 = low[1][j] * a00 + low[1][j + 1] * a10 + low[1][j + w] * a01 + low[1][j + w + 1] * a11;
        l2 = low[2][j] * a00 + low[2][j + 1] * a10 + low[2][j + w] * a01 + low[2][j + w + 1] * a11;
      } else { l0 = low[0][k]; l1 = low[1][k]; l2 = low[2][k]; }
      // dots breathe: the screen's grain is scaled per 3 px cell
      var tw = 1 + P.twinkle * Math.max(g.sky[k], mw) * g.cellV[((y / cs) | 0) * cw + ((x / cs) | 0)];
      var mult = 1;
      if (g.glint[k] > 0.002) mult += P.glint * g.glint[k] * Math.sin(0.16 * X - 2 * th + 0.8 * Math.sin(0.05 * Y)) * Math.sin(1.15 * Y + 3 * th);
      if (g.haze[k] > 0.002)        // standing, out-of-phase swells: the glow breathes, it never sweeps
        mult += P.haze * g.haze[k] * (0.6 * Math.sin(0.0043 * X + 1.1) * Math.sin(th + 0.3) +
                                      0.4 * Math.sin(0.0091 * X + 2.0) * Math.sin(2 * th + 1.7 + 0.6 * Math.sin(0.002 * X)));
      out[k * 4] = (l0 + gr[0][k] * tw) * mult;
      out[k * 4 + 1] = (l1 + gr[1][k] * tw) * mult;
      out[k * 4 + 2] = (l2 + gr[2][k] * tw) * mult;
    }
  };

  // ---- typography ----------------------------------------------------------------------
  B.prototype.ambientInit = function (preset, T, seed) {
    var p = typeof preset === 'string' ? PRESETS[preset] : preset;
    var R = U.rng(seed || 4242), self = this;
    this.ambient = { p: p, T: T, cells: [], clusters: [], particles: [] };
    // make sure every ambient character is in the glyph atlas
    var extra = Object.keys(POOLS).map(function (k) { return POOLS[k]; }).join('').split('');
    this.charset = Array.from(new Set(this.charset.concat(extra)));
    this.buildAtlas();
    var A = this.ambient, pick = function (set) { return set[(R() * set.length) | 0]; };
    var animated = [];
    for (var i = 0; i < this.n; i++) if (this.cells[i].kind === 1) animated.push(i);
    animated.forEach(function (i) {
      var c = self.cells[i];
      var cls = c.clip ? (c.y < 290 ? 'dense' : 'mid') : (c.stray ? 'stray' : 'light');
      var pool = cls === 'dense' ? POOLS.dense : cls === 'mid' ? POOLS.mid + POOLS.dense : POOLS.light;
      var st = { i: i, cls: cls, events: null, chars: null,
                 k1: 2 + ((R() * 5) | 0), k2: 3 + ((R() * 6) | 0), f1: R() * TAU, f2: R() * TAU,
                 gap: null };
      if (R() < (cls === 'stray' ? 0.85 : p.switchShare)) {
        var ev = [], ch = [], t = R() * p.interval[1], prev = c.ch;
        while (t < T - p.interval[0] * 0.5) {
          var nc; do { nc = pick(pool); } while (nc === prev && pool.length > 1);
          ev.push(t); ch.push(nc); prev = nc; t += lerp(p.interval[0], p.interval[1], R());
        }
        if (ev.length > 1) { st.events = ev; st.chars = ch; }
      }
      if (R() < p.gapShare) st.gap = { at: R() * T, len: lerp(0.9, 1.8, R()) };
      A.cells.push(st);
    });
    // clusters: spread through the loop, never two at once
    var hosts = A.cells.filter(function (st) { return st.cls !== 'stray' && self.cells[st.i].y > 250; });
    for (var k = 0; k < p.clusters; k++) {
      var h = self.cells[hosts[(R() * hosts.length) | 0].i];
      A.clusters.push({ x: h.x, y: h.y, r: lerp(p.clusterRadius[0], p.clusterRadius[1], R()),
                        at: (k + 0.1 + 0.6 * R()) * T / p.clusters, len: lerp(1.7, 2.6, R()) });
    }
    // drifting specks, also spread through the loop
    var src = A.cells.filter(function (st) { var c = self.cells[st.i]; return c.y > 270 && st.cls !== 'stray'; });
    for (k = 0; k < p.particles; k++) {
      var o = self.cells[src[(R() * src.length) | 0].i];
      A.particles.push({ x: o.x + (R() - 0.5) * 8, y: o.y + (R() - 0.3) * 6, at: (k + R()) * T / p.particles,
                         life: lerp(1.8, 3.6, R()), dy: lerp(p.drift[0], p.drift[1], R()), sway: (R() - 0.5) * 4,
                         ch: pick(POOLS.speck), tint: R() < 0.5 ? 1 : (R() < 0.3 ? 2 : 0), a: lerp(0.45, 0.8, R()) });
    }
    this.ambientBackground();
    var rg = this.region;
    this.ambientScratch = U.canvas(this.nameSolid.width, this.nameSolid.height);
    this.ambientScratchCtx = this.ambientScratch.getContext('2d');
    return this;
  };

  // character + cross-fade state of one cell at time t
  function charAt(st, home, t, T, fade) {
    if (!st.events) return [home, 1, null, 0];
    var ev = st.events, n = ev.length, j = -1;
    for (var q = 0; q < n; q++) if (ev[q] <= t) j = q;
    if (j < 0) j = n - 1;                                   // before the first event: wrap
    var since = cmod(t - ev[j], T), u = since / fade;
    var cur = st.chars[j], prev = st.chars[(j - 1 + n) % n];
    if (u >= 1) return [cur, 1, null, 0];
    var e = ease(u);
    return [cur, e, prev, 1 - e];
  }

  B.prototype.ambientFrame = function (t) {
    var A = this.ambient, p = A.p, T = A.T, s = this.scale, rg = this.region, ctx = this.ctx;
    t = cmod(t, T);
    var th = TAU * t / T;
    // background, then the static subtitle/logos and the static part of the name
    this.ambientBackgroundFrame(t);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    ctx.putImageData(this.bg.img, 0, 0);
    ctx.drawImage(this.overlay, 0, 0);
    var rx = Math.round(rg.x * s), ry = Math.round(rg.y * s);
    ctx.drawImage(this.nameSolid, rx, ry);
    // glyphs: in-letter ones go through the letter mask, the rest straight onto the frame
    var gc = this.ambientScratchCtx;
    gc.setTransform(1, 0, 0, 1, 0, 0); gc.globalCompositeOperation = 'source-over'; gc.globalAlpha = 1;
    gc.clearRect(0, 0, this.ambientScratch.width, this.ambientScratch.height);
    gc.setTransform(s, 0, 0, s, -rg.x * s, -rg.y * s);
    ctx.setTransform(s, 0, 0, s, 0, 0);
    for (var q = 0; q < A.cells.length; q++) {
      var st = A.cells[q], c = this.cells[st.i];
      var fl = 1 + (st.cls === 'stray' ? p.strayFlicker : p.flicker) *
               (0.6 * Math.sin(st.k1 * th + st.f1) + 0.4 * Math.sin(st.k2 * th + st.f2));
      var a = c.alpha * Math.min(1.12, fl);
      if (st.gap) {                                           // a slow fade out and back in
        var gt = cmod(t - st.gap.at, T) / st.gap.len;
        if (gt < 1) a *= 1 - Math.sin(Math.PI * gt) * 0.92;
      }
      var ox = 0, oy = 0, scramble = false;
      for (var k = 0; k < A.clusters.length; k++) {           // a cluster dissolving and rebuilding
        var cl = A.clusters[k], tau = cmod(t - cl.at, T) / cl.len;
        if (tau >= 1) continue;
        var d = Math.hypot(c.x - cl.x, c.y - cl.y) / cl.r;
        if (d >= 1) continue;
        var wgt = (1 - d * d) * smoothstep(0, 0.32, tau) * (1 - smoothstep(0.5, 1, tau));
        a *= 1 - 0.88 * wgt;
        var nx = (c.x - cl.x) / (d * cl.r + 0.01), ny = (c.y - cl.y) / (d * cl.r + 0.01);
        ox += nx * 3.5 * wgt; oy += (ny * 2 + 3) * wgt;
        if (wgt > 0.25) scramble = Math.floor(tau * cl.len * 9) + k * 31;
      }
      var tgt = c.clip ? gc : ctx, tint = c.tint;
      if (scramble !== false) {
        var pool = POOLS.dense + POOLS.mid;
        tgt.globalAlpha = Math.min(1, a);
        this.glyph(tgt, pool[(hash(st.i, scramble) * pool.length) | 0], tint, c.x + ox, c.y + oy, c.size);
        continue;
      }
      var cs = charAt(st, c.ch, t, T, p.fade);
      if (a * cs[1] > 0.01) { tgt.globalAlpha = Math.min(1, a * cs[1]); this.glyph(tgt, cs[0], tint, c.x + ox, c.y + oy, c.size, !ox && !oy); }
      if (cs[2] && a * cs[3] > 0.01) { tgt.globalAlpha = Math.min(1, a * cs[3]); this.glyph(tgt, cs[2], tint, c.x + ox, c.y + oy, c.size, !ox && !oy); }
    }
    gc.setTransform(1, 0, 0, 1, 0, 0); gc.globalAlpha = 1;
    gc.globalCompositeOperation = 'destination-in'; gc.drawImage(this.letterMask, 0, 0);
    gc.globalCompositeOperation = 'source-over';
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    ctx.drawImage(this.ambientScratch, rx, ry);
    // drifting specks
    ctx.setTransform(s, 0, 0, s, 0, 0);
    for (q = 0; q < A.particles.length; q++) {
      var pt = A.particles[q], age = cmod(t - pt.at, T) / pt.life;
      if (age >= 1) continue;
      var e = ease(age);
      ctx.globalAlpha = pt.a * Math.pow(Math.sin(Math.PI * age), 1.3);
      this.glyph(ctx, pt.ch, pt.tint, pt.x + pt.sway * Math.sin(Math.PI * age), pt.y + pt.dy * e, 0.85);
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };

  HB.AMBIENT = PRESETS;
})(typeof window !== 'undefined' ? window : globalThis);
