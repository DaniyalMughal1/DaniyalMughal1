/*!
 * Halftone × ASCII banner (Daniyal Mughal)
 *
 * One renderer for every output: the interactive page, the static PNG and the animated loop.
 * Plain Canvas 2D, no dependencies. Everything is laid out in "design pixels" (the 2000 × 667
 * mockup) and scaled to the canvas, so the resting frame is the same at every size.
 *
 *   const banner = await HalftoneBanner.create(canvas, { effect: { radius: 90 } });
 *   banner.start();          // interactive: binds pointer events, runs while something moves
 *
 * How the effect works (see README.md for the long version):
 *   - The lettering is built from the letter outlines in four bands, top to bottom: solid,
 *     a square halftone screen, rows of ASCII glyphs, and sparse glyph "residue" under the
 *     baseline. That resting picture is baked into one bitmap.
 *   - Every glyph cell inside the letters is also a particle with a home position. Cells in
 *     the solid part are "latent": invisible until the cursor uncovers them.
 *   - The cursor writes "energy" into a coarse field that heals over ~0.5 s. Where there is
 *     energy, the baked letters are cut away (destination-out with the upscaled field, so
 *     the edge is feathered) and the particles there are drawn live instead: pushed away
 *     from the cursor, dragged along its motion, scrambling characters, then springing home.
 *     Once the energy is gone they sit exactly on their baked twins, so the swap back is
 *     invisible.
 */
(function (root) {
  'use strict';

  var W = 2000, H = 667;

  var DEFAULTS = {
    // the landscape, graded from the original night plate by tools/grade_plate.py
    plate: 'assets/plate-ember.png',
    // the ungraded plate: only the ambient loop reads it, to find clouds, sea and glint
    maskPlate: 'assets/plate.png',
    fonts: {
      display: { family: 'HB Display', url: 'assets/fonts/InterDisplay-ExtraBold-ss07.woff2' },
      mono: { family: 'HB Mono', url: 'assets/fonts/GeistMono-Light.woff2' },
      glyph: { family: 'HB Glyph', url: 'assets/fonts/DepartureMono-Regular.woff2' }
    },
    // ink: the name, subtitle and most glyphs. ash: a dimmer off-white for glyph variety.
    // copper: the rare warm glyph, as if a few characters caught the sunset. logo: the marks
    // and the divider, a step softer than the type.
    color: { ink: '#EAEAEA', ash: '#BDB9B4', copper: '#A67D66', logo: '#D3D0CB' },

    // ---- type, measured from the approved mockup -------------------------------------
    name: {
      text: 'Daniyal Mughal',
      size: 199.3, x: 306, capTop: 154, tracking: -2.12,
      nudges: [-5, -2, -1, 0, 4, -1, 1, 0, 4, 1, -1, -1, 0, 1]   // per-letter dx to match the mockup
    },
    // vertical anatomy of the lettering (design px), top to bottom
    // (calibrated band by band against the mockup's brightness: tools/compare.py)
    profile: {
      solidEnd: 201,          // solid white above this line
      ditherEnd: 227,         // a fine pixel grid: the solid breaks into ~3 px squares
      gridPitch: 3.05,        // a quarter of a glyph cell
      gap: [0.06, 0.44],      // dark gap between squares, px, top → bottom
      drop: [0, 0.06],        // share of squares missing, top → bottom
      microEnd: 252,          // three rows of tiny solid glyphs on a half-size grid
      microPixel: 1.2, microDot: 1.4, microAlpha: [0.86, 0.6],
      ghost: [0.11, 0.05]     // faint letter fill under the glyph rows, top → baseline
    },
    ascii: {
      cellW: 12.2, cellH: 17, originX: 300.5, originY: 253,   // row A top edge = 253
      pixelX: 1.86, pixelY: 1.66,   // design px per font pixel (Departure Mono: 11 px grid font)
      dot: 0.88,              // dot size as a share of the font pixel (< 1 = dot-matrix gaps)
      dense: '#%@&8B0WMNHRQ$ЖШЩФЮДЯБßΩØÆŒ§',
      mid: '*+=x/\\1?%{}',
      light: ':;-.\'',
      residue: '.:\';-,=_~\'.:',
      scramble: '.:;+-=*#%@/\\01x',
      rowAlpha: [1, 1, 0.95],                // the three in-letter rows (A, B, C)
      rowKeep: [1, 0.95, 0.95],             // share of cells in those rows that get a glyph
      descAlpha: [0.85, 0.7, 0.5, 0.3],      // descender rows of y and g
      residueRows: [0.4, 0.24, 0.1, 0.04],   // fill probability for the rows under the baseline
      strays: 46,
      copper: [0.012, 0.05],   // share of resting glyphs in copper: top glyph row → bottom of the residue
      seed: 20251129
    },
    subtitle: {
      text: 'GTM Engineer Intern @ Slashy (YC S25)',
      size: 25.5, tracking: 0, centerX: 1000, capTop: 388, alpha: 0.9
    },
    // PROVISIONAL logos lifted from the mockup. Swap for the official marks (README.md).
    // treatment: 'none' = draw as-is; 'mono' = recolour to color.logo; 'mono-halftone' = that + dot screen
    logos: [
      { src: 'assets/logos/waterloo-provisional.png', x: 739, y: 452, w: 225, h: 55, treatment: 'mono' },
      { src: 'assets/logos/laurier-provisional.png', x: 1036, y: 446, w: 222, h: 61, treatment: 'mono' }
    ],
    divider: { x: 999.5, y0: 449, y1: 502, width: 1.7, alpha: 0.62 },

    // ---- the interaction -----------------------------------------------------------
    effect: {
      radius: 78,          // cursor influence radius (design px)
      falloff: 1.7,        // radial falloff exponent; higher = softer, smaller core
      strength: 1,         // displacement force multiplier
      push: 0.72,          // share of the radius that pushes glyphs; the rim only reveals them
      stiffness: 46,       // spring pulling glyphs home (1/s²)
      damping: 8.5,        // velocity damping (1/s)
      density: 1.6,        // glyph grid density inside the solid letters (1 = the resting rows' grid)
      glyphSize: 1,        // glyph scale multiplier
      opacityFalloff: 1,   // revealed glyph opacity toward the radius edge (higher = fades sooner)
      heal: 0.5,           // seconds for a disturbance to heal; sets the trail length
      scramble: 15,        // character swaps per second at full energy
      drag: 1.6,           // how strongly glyphs are swept along the cursor's motion
      jitter: 110,         // shimmer (design px/s²) at full energy
      dust: 0.55           // short-lived trail specks (0 = off)
    },
    interactive: true,
    maxScale: 2            // cap on device pixels per design pixel
  };

  // ---- small utilities ---------------------------------------------------------------
  function merge(a, b) {
    var out = Array.isArray(a) ? a.slice() : Object.assign({}, a);
    if (!b) return out;
    Object.keys(b).forEach(function (k) {
      var v = b[k];
      out[k] = v && typeof v === 'object' && !Array.isArray(v) && a && typeof a[k] === 'object' && !Array.isArray(a[k])
        ? merge(a[k], v) : v;
    });
    return out;
  }
  function rng(seed) {                       // mulberry32
    var s = seed >>> 0;
    return function () {
      s += 0x6D2B79F5; var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function smoothstep(a, b, x) { var t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function canvas(w, h) {
    var c = (typeof OffscreenCanvas !== 'undefined' && root.__HB_OFFSCREEN__ !== false)
      ? new OffscreenCanvas(Math.max(1, w), Math.max(1, h))
      : Object.assign(document.createElement('canvas'), { width: Math.max(1, w), height: Math.max(1, h) });
    return c;
  }
  function loadImage(src) {
    return new Promise(function (res, rej) {
      var im = new Image(); im.decoding = 'async';
      im.onload = function () { res(im); }; im.onerror = function () { rej(new Error('image failed: ' + src)); };
      im.src = src;
    });
  }
  function resolve(base, url) { return /^(data:|https?:|\/)/.test(url) ? url : base + url; }

  // ---- the banner ----------------------------------------------------------------------
  function Banner(el, cfg) {
    this.el = el; this.cfg = cfg;
    this.ctx = el.getContext('2d');
    this.scale = 1;
    this.pointer = null; this.prevPointer = null; this.pointerVel = { x: 0, y: 0 };
    this.time = 0; this.running = false; this.raf = 0;
    this.reduced = false;
  }

  Banner.prototype.init = async function (base) {
    var cfg = this.cfg;
    var fonts = Object.keys(cfg.fonts).map(function (k) {
      var f = cfg.fonts[k];
      var face = new FontFace(f.family, 'url(' + resolve(base, f.url) + ')');
      return face.load().then(function (ff) { document.fonts.add(ff); });
    });
    var imgs = [loadImage(resolve(base, cfg.plate))].concat(cfg.logos.map(function (l) { return loadImage(resolve(base, l.src)); }));
    await Promise.all(fonts);
    var loaded = await Promise.all(imgs);
    this.plate = loaded[0]; this.logoImgs = loaded.slice(1);
    this.layoutName();
    this.buildCells();
    this.region = { x: 120, y: 96, w: 1730, h: 330 };      // everything that can move lives here
    this.fieldRes = 5;
    this.fw = Math.ceil(this.region.w / this.fieldRes); this.fh = Math.ceil(this.region.h / this.fieldRes);
    this.field = new Float32Array(this.fw * this.fh);
    this.fieldCanvas = canvas(this.fw, this.fh);
    this.fieldCtx = this.fieldCanvas.getContext('2d');
    this.fieldImg = this.fieldCtx.createImageData(this.fw, this.fh);
    this.dust = [];
    this.resize();
    return this;
  };

  // letter positions: the mockup was matched with plain advances (no kerning) + tracking + nudges
  Banner.prototype.layoutName = function () {
    var n = this.cfg.name, c = canvas(8, 8).getContext('2d');
    c.font = n.size + 'px "' + this.cfg.fonts.display.family + '"';
    var x = n.x, letters = [];
    for (var i = 0; i < n.text.length; i++) {
      var ch = n.text[i];
      letters.push({ ch: ch, x: x + (n.nudges[i] || 0) });
      x += c.measureText(ch).width + n.tracking;
    }
    var m = c.measureText('D');
    this.baseline = n.capTop + m.actualBoundingBoxAscent;
    this.letters = letters;
    this.nameRight = x - n.tracking;
  };

  Banner.prototype.drawName = function (ctx) {
    var n = this.cfg.name;
    ctx.font = n.size + 'px "' + this.cfg.fonts.display.family + '"';
    ctx.textBaseline = 'alphabetic';
    for (var i = 0; i < this.letters.length; i++) ctx.fillText(this.letters[i].ch, this.letters[i].x, this.baseline);
  };

  // sample the letter mask once at design resolution to place every glyph cell
  Banner.prototype.buildCells = function () {
    var cfg = this.cfg, a = cfg.ascii, p = cfg.profile, e = cfg.effect;
    var R = rng(a.seed);
    var mc = canvas(W, H), m = mc.getContext('2d', { willReadFrequently: true });
    m.fillStyle = '#fff'; this.drawName(m);
    var data = m.getImageData(0, 0, W, H).data;
    function cover(x0, y0, w, h) {
      var s = 0, n = 0;
      for (var y = Math.max(0, y0 | 0); y < Math.min(H, (y0 + h) | 0); y += 2)
        for (var x = Math.max(0, x0 | 0); x < Math.min(W, (x0 + w) | 0); x += 2) { s += data[(y * W + x) * 4 + 3]; n++; }
      return n ? s / n / 255 : 0;
    }
    var cells = [];
    var x0 = a.originX, cw = a.cellW, ch = a.cellH;
    // the inkiest glyphs (most dots) read closest to the mockup's dense character rows
    var bits = this.glyphBits.bind(this);
    this.inky = a.dense.split('').filter(function (g, i, arr) { return arr.indexOf(g) === i; })
      .sort(function (p, q) { return bits(q).length - bits(p).length; }).slice(0, 6).join('');
    var cols = Math.ceil((this.nameRight - x0 + 20) / cw);
    var baseline = this.baseline;
    var self = this;
    function pick(set) { return set[(R() * set.length) | 0]; }
    function add(o) {
      o.phase = R() * 6.283;
      // resting glyphs are ink with a little ash; uncovered ones get a little more variety.
      // A few resting glyphs are copper, more of them toward the bottom of the dissolve. That
      // pick hashes the phase instead of drawing from R(), so the characters stay exactly as
      // they were.
      o.tint = o.kind === 1 ? (o.size < 1 && R() < 0.15 ? 1 : 0) : (R() < 0.7 ? 0 : (R() < 0.8 ? 1 : 2));
      if (o.kind === 1 && o.tint === 0) {
        var u = (o.phase * 4093.173) % 1;
        if (u < lerp(a.copper[0], a.copper[1], smoothstep(a.originY, baseline + 4 * ch, o.y))) o.tint = 2;
      }
      cells.push(o);
    }

    // column coverage just above the baseline: residue clusters under the letter stems
    var colCov = [];
    for (var c = 0; c < cols; c++) colCov.push(cover(x0 + c * cw, baseline - 3 * ch, cw, 3 * ch));

    // 1. latent glyphs inside the solid + screen zones (possibly on a denser grid)
    var d = Math.max(0.5, e.density), lw = cw / d, lh = ch / d;
    var rowsUp = Math.ceil((a.originY - (cfg.name.capTop - 4)) / lh);
    for (var r = 1; r <= rowsUp; r++) {
      var y = a.originY - r * lh;
      for (var cx = 0; cx < Math.ceil(cols * d); cx++) {
        var x = x0 + cx * lw, cov = cover(x, y, lw, lh);
        if (cov < 0.42) continue;
        add({ x: x + lw / 2, y: y + lh / 2, kind: 0, ch: pick(R() < 0.6 ? a.scramble : (R() < 0.5 ? self.inky : a.mid)), alpha: 0.95 * Math.min(1, cov * 1.2), size: 1 / d });
      }
    }
    // 2. in-letter ASCII rows, then descenders and residue under the baseline
    for (r = 0; r < 7; r++) {
      y = a.originY + r * ch;
      var below = y + ch * 0.5 > baseline;
      for (c = 0; c < cols; c++) {
        x = x0 + c * cw; cov = below ? cover(x, y, cw, ch) : cover(x, y, cw, Math.min(ch, baseline - y));
        if (!below) {
          if (cov < 0.26 || R() > a.rowKeep[r]) continue;
          var dense = cov > 0.7 ? 0.9 - r * 0.22 : 0.4;
          add({ x: x + cw / 2, y: y + ch / 2, kind: 1, clip: true, ch: pick(R() < dense ? (R() < 0.6 ? self.inky : a.dense) : a.mid),
                alpha: a.rowAlpha[r] * smoothstep(0.2, 0.75, cov), size: 1 });
        } else if (cov > 0.3) {                      // descender of y / g
          var k = Math.min(a.descAlpha.length - 1, r - 3);
          add({ x: x + cw / 2, y: y + ch / 2, kind: 1, clip: true, ch: pick(R() < 0.5 ? a.dense : a.mid),
                alpha: a.descAlpha[k] * smoothstep(0.25, 0.7, cov), size: 1 });
        } else {
          var rr = Math.min(a.residueRows.length - 1, r - 3);
          var prob = a.residueRows[rr] * (0.35 + 1.1 * colCov[c]);
          if (R() > prob) continue;
          var heavy = rr === 0 && colCov[c] > 0.45 ? 0.3 : 0.06;
          add({ x: x + cw / 2 + (R() - 0.5) * 2, y: y + ch / 2, kind: 1, residue: true, ch: pick(R() < heavy ? (R() < 0.5 ? a.dense : a.mid) : a.residue),
                alpha: lerp(0.45, 0.85, R()) * (1 - rr * 0.16), size: 0.92 });
        }
      }
    }
    // 3. strays: a few loose glyphs around the name, denser near its ends
    for (var s = 0; s < a.strays; s++) {
      var side = R(), sx, sy;
      if (side < 0.45) { sx = lerp(110, 300, Math.pow(R(), 0.7)); sy = lerp(185, 345, R()); }
      else if (side < 0.72) { sx = lerp(1735, 1800, R()); sy = lerp(225, 330, R()); }
      else { sx = lerp(330, 1700, R()); sy = lerp(118, 150, R()); }
      if (cover(sx - 6, sy - 8, 12, 16) > 0.05) continue;
      sx = x0 + Math.round((sx - x0) / cw) * cw + cw / 2;
      sy = a.originY + Math.round((sy - a.originY) / ch) * ch + ch / 2;
      add({ x: sx, y: sy, kind: 1, stray: true, ch: pick(R() < 0.25 ? a.mid : a.light), alpha: lerp(0.28, 0.62, R()), size: 0.85 });
    }

    // struct-of-arrays for the hot loop
    var n = cells.length;
    this.n = n; this.cells = cells;
    this.hx = new Float32Array(n); this.hy = new Float32Array(n);
    this.px = new Float32Array(n); this.py = new Float32Array(n);
    this.vx = new Float32Array(n); this.vy = new Float32Array(n);
    this.cur = new Array(n); this.awake = new Uint8Array(n);
    for (var i = 0; i < n; i++) {
      this.hx[i] = this.px[i] = cells[i].x; this.hy[i] = this.py[i] = cells[i].y; this.cur[i] = cells[i].ch;
    }
    this.charset = Array.from(new Set((a.dense + a.mid + a.light + a.residue + ':.\'').split('')));
    // scrambling leans on the plain ASCII set: . : ; + - = * # % @ / \ 0 1 x
    this.scrambleSet = (a.scramble + a.scramble + '#%@&8B0').split('');
    this.R = R;
    this.grid = { cw: cw, ch: ch };
  };

  // ---- resolution-dependent layers ------------------------------------------------------
  Banner.prototype.resize = function (cssWidth) {
    var el = this.el, dpr = (root.devicePixelRatio || 1);
    var w = cssWidth || el.clientWidth || W;
    var px = Math.round(Math.min(w * dpr, W * this.cfg.maxScale));
    if (this.cfg.fixedScale) px = Math.round(W * this.cfg.fixedScale);
    if (px === this._px) return;
    this._px = px;
    el.width = px; el.height = Math.round(px * H / W);
    this.scale = px / W;
    this.buildAtlas();
    this.buildLayers();
    this.drawRest();
  };

  // Departure Mono is drawn on an 11 px grid (7 px advance, 14 px from ascender to descender).
  // Rasterise each glyph once at 4 px per font pixel and keep the on/off grid, so glyphs can
  // be drawn as separate dots at any size: the dot-matrix texture of the mockup.
  Banner.prototype.glyphBits = function (ch) {
    var cache = this._bits || (this._bits = {});
    if (cache[ch]) return cache[ch];
    var K = 4, cols = 7, rows = 14;
    var cv = canvas(cols * K, rows * K), c = cv.getContext('2d', { willReadFrequently: true });
    c.font = (11 * K) + 'px "' + this.cfg.fonts.glyph.family + '"';
    c.textBaseline = 'alphabetic'; c.fillStyle = '#fff';
    c.fillText(ch, 0, 11 * K);
    var d = c.getImageData(0, 0, cv.width, cv.height).data, on = [];
    for (var r = 0; r < rows; r++) for (var q = 0; q < cols; q++)
      if (d[((r * K + K / 2) * cv.width + q * K + K / 2) * 4 + 3] > 127) on.push(q, r);
    return (cache[ch] = on);
  };

  // Dots of one glyph centred on (x, y). Units are whatever ctx draws in; call it in device
  // pixels (identity transform) so every dot snaps to whole pixels and stays crisp white.
  // fx / fy = size of one font pixel, dot = dot size as a share of it.
  Banner.prototype.dots = function (ctx, ch, x, y, fx, fy, dot) {
    var on = this.glyphBits(ch), ox = x - 3.5 * fx, oy = y - 6.6 * fy;
    var dw = Math.max(1, Math.round(fx * dot)), dh = Math.max(1, Math.round(fy * dot));
    for (var i = 0; i < on.length; i += 2)
      ctx.fillRect(Math.round(ox + on[i] * fx + (fx - dw) / 2), Math.round(oy + on[i + 1] * fy + (fy - dh) / 2), dw, dh);
  };

  Banner.prototype.buildAtlas = function () {
    var s = this.scale, a = this.cfg.ascii, e = this.cfg.effect, col = this.cfg.color;
    var fx = a.pixelX * e.glyphSize * s, fy = a.pixelY * e.glyphSize * s;
    var cw = Math.ceil(9 * fx) + 2, chh = Math.ceil(16 * fy) + 2;
    var tints = [col.ink, col.ash, col.copper];
    var chars = Array.from(new Set(this.charset.concat(this.scrambleSet)));
    var cv = canvas(cw * chars.length, chh * tints.length), c = cv.getContext('2d');
    var map = {};
    for (var t = 0; t < tints.length; t++) {
      c.fillStyle = tints[t];
      for (var i = 0; i < chars.length; i++) {
        this.dots(c, chars[i], i * cw + Math.floor(cw / 2), t * chh + Math.floor(chh / 2), fx, fy, a.dot);
        if (t === 0) map[chars[i]] = i;
      }
    }
    this.atlas = { canvas: cv, cw: cw, ch: chh, map: map, ox: Math.floor(cw / 2) / s, oy: Math.floor(chh / 2) / s, dw: cw / s, dh: chh / s };
  };

  // draw a glyph from the atlas centred on (x, y) in design px. snap = land on whole device
  // pixels (used for the baked resting frame so it stays crisp; moving glyphs don't need it)
  Banner.prototype.glyph = function (ctx, ch, tint, x, y, size, snap) {
    var A = this.atlas, i = A.map[ch];
    if (i === undefined) return;
    var dw = A.dw * size, dh = A.dh * size, dx = x - A.ox * size, dy = y - A.oy * size;
    if (snap) { var s = this.scale; dx = Math.round(dx * s) / s; dy = Math.round(dy * s) / s; }
    ctx.drawImage(A.canvas, i * A.cw, tint * A.ch, A.cw, A.ch, dx, dy, dw, dh);
  };

  Banner.prototype.buildLayers = function () {
    var s = this.scale, cfg = this.cfg, p = cfg.profile, rg = this.region;
    var CW = this.el.width, CH = this.el.height;

    // base: plate + subtitle + logos (everything that never moves)
    var base = canvas(CW, CH), b = base.getContext('2d');
    b.setTransform(s, 0, 0, s, 0, 0);
    b.imageSmoothingQuality = 'high';
    b.drawImage(this.plate, 0, 0, W, H);
    this.drawSubtitle(b);
    this.drawLogos(b);
    this.base = base;
    var ov = canvas(CW, CH), o = ov.getContext('2d');      // subtitle + logos alone (ambient.js)
    o.setTransform(s, 0, 0, s, 0, 0); this.drawSubtitle(o); this.drawLogos(o);
    this.overlay = ov;

    // name: solid → square screen → ghost, plus the resting glyphs
    var nm = canvas(Math.ceil(rg.w * s), Math.ceil(rg.h * s)), c = nm.getContext('2d');
    c.setTransform(s, 0, 0, s, -rg.x * s, -rg.y * s);
    // a) the letters, through a vertical "screen" mask
    var lt = canvas(nm.width, nm.height), l = lt.getContext('2d');
    l.setTransform(s, 0, 0, s, -rg.x * s, -rg.y * s);
    l.fillStyle = cfg.color.ink; this.drawName(l);
    var sc = canvas(nm.width, nm.height), m = sc.getContext('2d');
    m.setTransform(s, 0, 0, s, -rg.x * s, -rg.y * s);
    m.fillStyle = '#fff';
    m.fillRect(rg.x, rg.y, rg.w, p.solidEnd - rg.y);
    var R = rng(this.cfg.ascii.seed + 1), a = this.cfg.ascii;
    var x0 = a.originX, xEnd = this.nameRight + 20;
    // a fine pixel grid: the solid breaks into ~3 px squares whose gaps widen downward
    var gp = p.gridPitch, rows = Math.round((p.ditherEnd - p.solidEnd) / gp);
    m.clearRect(rg.x, p.solidEnd, rg.w, p.ditherEnd - p.solidEnd);
    for (var k = 0; k < rows; k++) {
      var y = p.solidEnd + k * gp, t = (k + 0.5) / rows;
      var gap = lerp(p.gap[0], p.gap[1], t), drop = lerp(p.drop[0], p.drop[1], t);
      for (var x = x0 - gp * 2; x < xEnd; x += gp) {
        if (R() < drop) continue;
        var gg = Math.max(0, gap * lerp(0.6, 1.4, R()));
        m.fillRect(x + gg / 2, y + gg / 2, gp - gg, gp - gg);
      }
    }
    // three rows of tiny solid glyphs on a half-size grid: the letter turning into characters
    m.setTransform(1, 0, 0, 1, -rg.x * s, -rg.y * s);
    var mw = a.cellW / 2, mh = (p.microEnd - p.ditherEnd) / 3, fpm = p.microPixel * s;
    for (var r = 0; r < 3; r++) {
      m.globalAlpha = lerp(p.microAlpha[0], p.microAlpha[1], r / 2);
      for (x = x0; x < xEnd; x += mw) {
        var q = R(), set = r === 0 ? (q < 0.55 ? this.inky : a.dense) : r === 1 ? (q < 0.5 ? a.dense : a.mid) : (q < 0.65 ? a.mid : a.light);
        this.dots(m, set[(R() * set.length) | 0], (x + mw / 2) * s, (p.ditherEnd + (r + 0.5) * mh) * s, fpm, fpm, p.microDot);
      }
    }
    m.globalAlpha = 1;
    m.setTransform(s, 0, 0, s, -rg.x * s, -rg.y * s);
    // ghost fill below, fading toward (and through) the baseline
    var top = p.microEnd, bot = this.baseline + 40;
    var g = m.createLinearGradient(0, top, 0, bot);
    var ink = this.cfg.color.ink;
    g.addColorStop(0, rgba(ink, p.ghost[0]));
    g.addColorStop((this.baseline - top) / (bot - top), rgba(ink, p.ghost[1]));
    g.addColorStop(1, rgba(ink, 0));
    m.fillStyle = g; m.fillRect(rg.x, p.ditherEnd, rg.w, bot - p.ditherEnd);
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = 'destination-in'; l.drawImage(sc, 0, 0);
    this.nameSolid = lt;
    c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(lt, 0, 0);
    // b) resting glyphs. The ones inside the letters are clipped to the letter shapes (grown by
    //    ~1 px), so the lower half still reads as the letters, as in the mockup.
    var gl = canvas(nm.width, nm.height), gc = gl.getContext('2d');
    gc.setTransform(s, 0, 0, s, -rg.x * s, -rg.y * s);
    c.setTransform(s, 0, 0, s, -rg.x * s, -rg.y * s);
    for (var i = 0; i < this.n; i++) {
      var cell = this.cells[i];
      if (cell.kind !== 1) continue;
      var tc = cell.clip ? gc : c;
      tc.globalAlpha = cell.alpha;
      this.glyph(tc, cell.ch, cell.tint, cell.x, cell.y, cell.size, true);
    }
    c.globalAlpha = 1; gc.globalAlpha = 1;
    var lm = canvas(nm.width, nm.height), lc = lm.getContext('2d');
    lc.setTransform(s, 0, 0, s, -rg.x * s, -rg.y * s);
    lc.fillStyle = '#fff'; lc.strokeStyle = '#fff'; lc.lineWidth = 2.2; lc.lineJoin = 'round';
    this.drawName(lc);
    var n0 = cfg.name; lc.font = n0.size + 'px "' + cfg.fonts.display.family + '"';
    for (var li = 0; li < this.letters.length; li++) lc.strokeText(this.letters[li].ch, this.letters[li].x, this.baseline);
    gc.setTransform(1, 0, 0, 1, 0, 0); gc.globalCompositeOperation = 'destination-in'; gc.drawImage(lm, 0, 0);
    this.letterMask = lm;
    c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(gl, 0, 0);
    this.nameRest = nm;
    this.work = canvas(nm.width, nm.height);
    this.workCtx = this.work.getContext('2d');

    // rest frame = base + name
    var rest = canvas(CW, CH), r = rest.getContext('2d');
    r.drawImage(base, 0, 0); r.drawImage(nm, Math.round(rg.x * s), Math.round(rg.y * s));
    this.rest = rest;
  };

  Banner.prototype.drawSubtitle = function (c) {
    var st = this.cfg.subtitle;
    c.save();
    c.font = st.size + 'px "' + this.cfg.fonts.mono.family + '"';
    c.fillStyle = this.cfg.color.ink; c.globalAlpha = st.alpha; c.textBaseline = 'alphabetic';
    var adv = c.measureText('M').width + st.tracking, n = st.text.length;
    var width = adv * (n - 1) + c.measureText(st.text[n - 1]).width;
    var x = st.centerX - width / 2, base = st.capTop + c.measureText('G').actualBoundingBoxAscent;
    for (var i = 0; i < n; i++) c.fillText(st.text[i], x + i * adv, base);
    c.restore();
  };

  Banner.prototype.drawLogos = function (c) {
    var cfg = this.cfg, s = this.scale;
    for (var i = 0; i < cfg.logos.length; i++) {
      var L = cfg.logos[i], img = this.logoImgs[i];
      if (L.treatment === 'none') { c.drawImage(img, L.x, L.y, L.w, L.h); continue; }
      // recolour to ink (and optionally screen it) at device resolution
      var tw = Math.ceil(L.w * s), th = Math.ceil(L.h * s), t = canvas(tw, th), tc = t.getContext('2d');
      tc.drawImage(img, 0, 0, tw, th);
      tc.globalCompositeOperation = 'source-in'; tc.fillStyle = cfg.color.logo || cfg.color.ink; tc.fillRect(0, 0, tw, th);
      if (L.treatment === 'mono-halftone') {
        var dot = canvas(Math.max(2, Math.round(3 * s)), Math.max(2, Math.round(3 * s))), dc = dot.getContext('2d');
        dc.fillStyle = '#fff'; var r = dot.width * 0.42;
        dc.beginPath(); dc.arc(dot.width / 2, dot.height / 2, r, 0, 6.283); dc.fill();
        dc.globalAlpha = 0.55; dc.fillRect(0, 0, dot.width, dot.height);
        tc.globalCompositeOperation = 'destination-in'; tc.fillStyle = tc.createPattern(dot, 'repeat'); tc.fillRect(0, 0, tw, th);
      }
      c.drawImage(t, L.x, L.y, L.w, L.h);
    }
    var d = cfg.divider;
    if (d) { c.save(); c.globalAlpha = d.alpha; c.fillStyle = cfg.color.logo || cfg.color.ink; c.fillRect(d.x - d.width / 2, d.y0, d.width, d.y1 - d.y0); c.restore(); }
  };

  Banner.prototype.drawRest = function () {
    var ctx = this.ctx; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(this.rest, 0, 0);
    this.prevBounds = null; this.restShown = true;
  };

  // live-tune the effect (the ?tune panel uses this); density / glyphSize rebuild the glyphs
  Banner.prototype.configure = function (effect) {
    var before = this.cfg.effect;
    this.cfg.effect = merge(before, effect);
    if (this.cfg.effect.density !== before.density || this.cfg.effect.glyphSize !== before.glyphSize) {
      this.buildCells(); this._px = 0; this.resize();
    }
    if (this.wake) this.wake();
  };

  // back to the resting state (used by the capture tool between runs)
  Banner.prototype.reset = function () {
    this.field.fill(0); this.dust.length = 0; this.awake.fill(0);
    this.px.set(this.hx); this.py.set(this.hy); this.vx.fill(0); this.vy.fill(0);
    for (var i = 0; i < this.n; i++) this.cur[i] = this.cells[i].ch;
    this.pointer = this.prevPointer = null; this.pointerVel = { x: 0, y: 0 };
    this.time = 0; this.active = 0; this.maxEnergy = 0; this.R = rng(this.cfg.ascii.seed + 7);
    this.still = 0; this.amp = 0; this.bounds = this.prevBounds = null;
  };

  // ---- simulation ------------------------------------------------------------------------
  Banner.prototype.setPointer = function (x, y) {
    if (x === null || x === undefined) { this.pointer = null; return; }
    this.pointer = { x: x, y: y };
  };

  Banner.prototype.fieldAt = function (x, y) {
    var fx = (x - this.region.x) / this.fieldRes - 0.5, fy = (y - this.region.y) / this.fieldRes - 0.5;
    var ix = Math.floor(fx), iy = Math.floor(fy);
    if (ix < 0 || iy < 0 || ix >= this.fw - 1 || iy >= this.fh - 1) return 0;
    var tx = fx - ix, ty = fy - iy, f = this.field, w = this.fw, i = iy * w + ix;
    return (f[i] * (1 - tx) + f[i + 1] * tx) * (1 - ty) + (f[i + w] * (1 - tx) + f[i + w + 1] * tx) * ty;
  };

  Banner.prototype.stamp = function (x, y, amp) {
    var e = this.cfg.effect, rad = e.radius, res = this.fieldRes, rg = this.region;
    var x0 = Math.max(0, Math.floor((x - rad - rg.x) / res)), x1 = Math.min(this.fw - 1, Math.ceil((x + rad - rg.x) / res));
    var y0 = Math.max(0, Math.floor((y - rad - rg.y) / res)), y1 = Math.min(this.fh - 1, Math.ceil((y + rad - rg.y) / res));
    var f = this.field, w = this.fw;
    for (var j = y0; j <= y1; j++) {
      var cy = rg.y + (j + 0.5) * res - y;
      for (var i = x0; i <= x1; i++) {
        var cx = rg.x + (i + 0.5) * res - x, d = Math.sqrt(cx * cx + cy * cy) / rad;
        if (d >= 1) continue;
        var v = amp * Math.pow(1 - d * d, e.falloff);
        if (v > f[j * w + i]) f[j * w + i] = v;
      }
    }
  };

  Banner.prototype.step = function (dt) {
    var e = this.cfg.effect;
    dt = Math.min(dt, 1 / 30);
    this.time += dt;
    // A moving pointer disturbs the letters; one that rests for a moment lets them rebuild
    // underneath it (and lets the loop go to sleep).
    var P = this.pointer, Q = this.prevPointer;
    if (P) {
      var moved = Q ? Math.hypot(P.x - Q.x, P.y - Q.y) : 1;
      this.still = moved > 0.4 ? 0 : (this.still || 0) + dt;
      var amp = this.amp = 1 - smoothstep(0.6, 1.8, this.still);
      if (Q) {
        var dx = P.x - Q.x, dy = P.y - Q.y, len = Math.sqrt(dx * dx + dy * dy);
        var steps = Math.max(1, Math.ceil(len / (e.radius * 0.25)));
        if (amp > 0) for (var k = 1; k <= steps; k++) this.stamp(Q.x + dx * k / steps, Q.y + dy * k / steps, amp);
        this.pointerVel.x = lerp(this.pointerVel.x, dx / dt, 0.35);
        this.pointerVel.y = lerp(this.pointerVel.y, dy / dt, 0.35);
      } else this.stamp(P.x, P.y, amp);
      this.prevPointer = { x: P.x, y: P.y };
    } else {
      this.prevPointer = null; this.amp = 0;
      this.pointerVel.x *= 0.8; this.pointerVel.y *= 0.8;
    }
    // heal, and track the box that has energy in it (for the dirty-rect redraw)
    var f = this.field, decay = Math.exp(-dt / (e.heal * 0.42)), maxE = 0, fw = this.fw;
    var bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
    for (var i = 0; i < f.length; i++) {
      var v = f[i];
      if (v === 0) continue;
      v *= decay; if (v < 0.004) v = 0; f[i] = v;
      if (v > 0) {
        if (v > maxE) maxE = v;
        var ix = i % fw, iy = (i / fw) | 0;
        if (ix < bx0) bx0 = ix; if (ix > bx1) bx1 = ix; if (iy < by0) by0 = iy; if (iy > by1) by1 = iy;
      }
    }
    this.maxEnergy = maxE;
    var rs = this.fieldRes, rg = this.region;
    if (maxE > 0) { bx0 = rg.x + bx0 * rs; bx1 = rg.x + (bx1 + 1) * rs; by0 = rg.y + by0 * rs; by1 = rg.y + (by1 + 1) * rs; }

    // particles
    var n = this.n, hx = this.hx, hy = this.hy, px = this.px, py = this.py, vx = this.vx, vy = this.vy;
    var R = this.R, rad = e.radius * e.push, k2 = e.stiffness, damp = Math.exp(-e.damping * dt);
    var force = 1300 * e.strength * (this.amp || 0), pv = this.pointerVel, active = 0;
    var swap = e.scramble * dt;
    for (i = 0; i < n; i++) {
      var en = this.fieldAt(hx[i], hy[i]);
      var ox = px[i] - hx[i], oy = py[i] - hy[i];
      if (en === 0 && !this.awake[i]) continue;
      if (en === 0 && ox * ox + oy * oy < 0.0025 && vx[i] * vx[i] + vy[i] * vy[i] < 0.01) {
        px[i] = hx[i]; py[i] = hy[i]; vx[i] = vy[i] = 0; this.awake[i] = 0;
        this.cur[i] = this.cells[i].ch; continue;
      }
      this.awake[i] = 1; active++;
      var ax = -k2 * ox, ay = -k2 * oy;
      if (P && force > 0) {
        var rx = px[i] - P.x, ry = py[i] - P.y, d = Math.sqrt(rx * rx + ry * ry) + 0.001;
        if (d < rad) {
          var fall = 1 - d / rad, fz = force * fall * fall;
          ax += rx / d * fz; ay += ry / d * fz * 0.8;
          ax += pv.x * e.drag * fall; ay += pv.y * e.drag * fall;
        }
      }
      var jt = e.jitter * en;
      ax += Math.sin(this.time * 9 + this.cells[i].phase * 3) * jt;
      ay += Math.cos(this.time * 7.3 + this.cells[i].phase * 5) * jt;
      vx[i] = (vx[i] + ax * dt) * damp; vy[i] = (vy[i] + ay * dt) * damp;
      px[i] += vx[i] * dt; py[i] += vy[i] * dt;
      if (px[i] < bx0) bx0 = px[i]; if (px[i] > bx1) bx1 = px[i]; if (py[i] < by0) by0 = py[i]; if (py[i] > by1) by1 = py[i];
      if (hx[i] < bx0) bx0 = hx[i]; if (hx[i] > bx1) bx1 = hx[i]; if (hy[i] < by0) by0 = hy[i]; if (hy[i] > by1) by1 = hy[i];
      // characters scramble while energised and resolve to their own glyph as they heal
      if (en > 0.22) { if (R() < swap * en) this.cur[i] = this.scrambleSet[(R() * this.scrambleSet.length) | 0]; }
      else if (en < 0.12) this.cur[i] = this.cells[i].ch;
      // dust: a few specks peel off fast-moving glyphs
      if (e.dust > 0 && en > 0.45 && R() < e.dust * dt * 2.2 * Math.min(1, Math.hypot(pv.x, pv.y) / 600)) {
        this.dust.push({ x: px[i], y: py[i], vx: vx[i] * 0.6 + pv.x * 0.12 + (R() - 0.5) * 40, vy: vy[i] * 0.6 + pv.y * 0.12 + (R() - 0.5) * 40,
                         life: 0, max: lerp(0.25, 0.6, R()), ch: R() < 0.6 ? '.' : (R() < 0.5 ? ':' : '\''), tint: R() < 0.85 ? 1 : 2 });
      }
    }
    for (i = this.dust.length - 1; i >= 0; i--) {
      var q = this.dust[i]; q.life += dt;
      if (q.life > q.max) { this.dust.splice(i, 1); continue; }
      q.vx *= Math.exp(-3 * dt); q.vy *= Math.exp(-3 * dt); q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.x < bx0) bx0 = q.x; if (q.x > bx1) bx1 = q.x; if (q.y < by0) by0 = q.y; if (q.y > by1) by1 = q.y;
    }
    if (this.dust.length > 220) this.dust.splice(0, this.dust.length - 220);
    this.active = active;
    this.bounds = bx1 > bx0 ? { x0: bx0, y0: by0, x1: bx1, y1: by1 } : null;
    return active > 0 || maxE > 0 || this.dust.length > 0 || (!!P && this.amp > 0);
  };

  // ---- drawing ---------------------------------------------------------------------------
  // Only the rectangle that changed is redrawn: this frame's activity plus last frame's.
  Banner.prototype.draw = function () {
    var ctx = this.ctx, s = this.scale, rg = this.region, e = this.cfg.effect;
    var b = this.bounds, pb = this.prevBounds;
    this.prevBounds = b;
    if (!b && !pb) { if (!this.restShown) { this.drawRest(); this.restShown = true; } return; }
    this.restShown = false;
    var u = b && pb ? { x0: Math.min(b.x0, pb.x0), y0: Math.min(b.y0, pb.y0), x1: Math.max(b.x1, pb.x1), y1: Math.max(b.y1, pb.y1) } : (b || pb);
    var pad = 16;     // half a glyph cell and then some
    var rx = Math.round(rg.x * s), ry = Math.round(rg.y * s), rw = this.nameRest.width, rh = this.nameRest.height;
    var dx0 = Math.max(rx, Math.floor((u.x0 - pad) * s)), dy0 = Math.max(ry, Math.floor((u.y0 - pad) * s));
    var dx1 = Math.min(rx + rw, Math.ceil((u.x1 + pad) * s)), dy1 = Math.min(ry + rh, Math.ceil((u.y1 + pad) * s));
    if (dx1 <= dx0 || dy1 <= dy0) return;
    var dw = dx1 - dx0, dh = dy1 - dy0, wx = dx0 - rx, wy = dy0 - ry;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath(); ctx.rect(dx0, dy0, dw, dh); ctx.clip();
    ctx.drawImage(this.base, dx0, dy0, dw, dh, dx0, dy0, dw, dh);
    // 1. the baked name, cut away where there is energy (feathered by upscaling the field)
    var img = this.fieldImg.data, f = this.field;
    for (var i = 0; i < f.length; i++) img[i * 4 + 3] = f[i] > 0 ? 255 * smoothstep(0.02, 0.55, f[i]) : 0;
    this.fieldCtx.putImageData(this.fieldImg, 0, 0);
    var w = this.workCtx;
    w.save(); w.beginPath(); w.rect(wx, wy, dw, dh); w.clip();
    w.globalCompositeOperation = 'copy'; w.drawImage(this.nameRest, 0, 0);
    w.globalCompositeOperation = 'destination-out'; w.imageSmoothingEnabled = true; w.imageSmoothingQuality = 'high';
    w.drawImage(this.fieldCanvas, 0, 0, this.fw, this.fh, 0, 0, this.fw * this.fieldRes * s, this.fh * this.fieldRes * s);
    w.restore();
    ctx.drawImage(this.work, wx, wy, dw, dh, dx0, dy0, dw, dh);
    // 2. live glyphs
    ctx.setTransform(s, 0, 0, s, 0, 0);
    var P = this.pointer, rad = e.radius;
    for (i = 0; i < this.n; i++) {
      if (!this.awake[i]) continue;
      var cell = this.cells[i], en = this.fieldAt(this.hx[i], this.hy[i]);
      var m = smoothstep(0.02, 0.55, en), a;
      if (cell.kind === 0) {
        // latent glyph: shows where the solid letter has been cut away, a little dimmer
        // toward the edge of the disturbance
        var edge = 1;
        if (P) { var dd = Math.hypot(this.px[i] - P.x, this.py[i] - P.y) / (rad * 1.2); edge = 1 - Math.pow(Math.min(1, dd), 3 / Math.max(0.2, e.opacityFalloff)) * 0.35; }
        a = cell.alpha * m * edge;
      } else {
        // resting glyph: its baked twin is cut away by the same mask (1 - m), so the live copy
        // takes the other share; at the home position the two sum to the resting picture
        a = cell.alpha * m;
      }
      if (a < 0.01) continue;
      ctx.globalAlpha = Math.min(1, a);
      this.glyph(ctx, this.cur[i], en > 0.6 ? 0 : cell.tint, this.px[i], this.py[i], cell.size);
    }
    // 3. dust
    for (i = 0; i < this.dust.length; i++) {
      var q = this.dust[i], life = q.life / q.max;
      ctx.globalAlpha = 0.55 * (1 - life) * (1 - life);
      this.glyph(ctx, q.ch, q.tint, q.x, q.y, 0.8);
    }
    ctx.restore();
  };

  // ---- interactive loop -----------------------------------------------------------------
  Banner.prototype.start = function () {
    var self = this, el = this.el;
    this.reduced = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (this.reduced || !this.cfg.interactive) { this.drawRest(); return this; }
    var last = 0;
    function toDesign(ev) {
      var r = el.getBoundingClientRect();
      return { x: (ev.clientX - r.left) / r.width * W, y: (ev.clientY - r.top) / r.height * H };
    }
    function frame(t) {
      var dt = last ? (t - last) / 1000 : 1 / 60; last = t;
      var alive = self.step(dt);
      self.draw();
      if (alive && self.visible !== false) self.raf = requestAnimationFrame(frame);
      else { self.running = false; last = 0; }
    }
    this.wake = function () { if (!self.running) { self.running = true; last = 0; self.raf = requestAnimationFrame(frame); } };
    el.addEventListener('pointermove', function (ev) { var p = toDesign(ev); self.setPointer(p.x, p.y); self.wake(); });
    el.addEventListener('pointerdown', function (ev) { var p = toDesign(ev); self.setPointer(p.x, p.y); self.wake(); });
    ['pointerleave', 'pointercancel', 'pointerup'].forEach(function (t) {
      el.addEventListener(t, function (ev) { if (t !== 'pointerup' || ev.pointerType !== 'mouse') { self.setPointer(null); self.wake(); } });
    });
    if (root.ResizeObserver) new ResizeObserver(function () { self.resize(); self.wake(); }).observe(el);
    if (root.IntersectionObserver) new IntersectionObserver(function (es) {
      self.visible = es[0].isIntersecting; if (self.visible) self.wake();
    }).observe(el);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) self.wake(); });
    return this;
  };

  root.HalftoneBanner = {
    DEFAULTS: DEFAULTS,
    W: W, H: H,
    Banner: Banner, util: { rng: rng, smoothstep: smoothstep, lerp: lerp, canvas: canvas },
    create: async function (el, opts, base) {
      var b = new Banner(el, merge(DEFAULTS, opts || {}));
      await b.init(base || '');
      return b;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
