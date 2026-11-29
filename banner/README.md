# the banner

The profile header: the approved halftone landscape with the name dissolving into ASCII. One
renderer (`banner.js`, plain Canvas 2D, no dependencies) draws every version, so they can't
drift apart:

```
assets/banner.avif          README default: ambient loop (expressive), animated AVIF, 16 s, ~2 MB
assets/banner-still.webp    README for reduced motion and browsers without AVIF: resting frame, ~0.3 MB
assets/banner.webp          the earlier cursor-sweep loop, in the old blue (not used by the README)
assets/banner.png           the resting frame, lossless (the high-res master still)
assets/links/               the README's orange nav links, one SVG per link and GitHub theme
banner/index.html           interactive version: real cursor, GitHub Pages / portfolio ready
banner/banner.js            the renderer + effect (everything tunable lives in DEFAULTS)
banner/ambient.js           ambient mode for the README loop (PRESETS: subtle, balanced, expressive)
banner/assets/plate.png     the first mockup's landscape with the lettering removed (blue night)
banner/assets/plate-ember.png  that plate graded to charcoal with sunset light (what's drawn)
banner/assets/logos/        PROVISIONAL logos lifted from the mockup (replace, see below)
banner/assets/fonts/        Inter Display ExtraBold, Geist Mono Light, Departure Mono, and a
                            Geist Sans subset for the link SVGs (all OFL)
banner/reference/           the approved mockups: mockup.webp (layout) and mockup-ember.webp
                            (the charcoal and copper palette)
banner/tools/               plate + logo extraction, grade, links, renderer, previews, recording
banner/preview/             local review output (git-ignored)
```

## Regenerate

```bash
cd banner
bun install                       # playwright-core only (headless Chromium for rendering)
bun run render                    # ../assets/banner.{png,webp} + banner-still.webp (~40 s)
bun tools/ambient.ts expressive --publish   # ../assets/banner.avif, the README loop (~35 s)
bun run preview                   # README as GitHub renders it: desktop/mobile × light/dark
bun run record                    # preview/interactive-demo.mp4 with a scripted mouse
bun run bench                     # frame times for the interactive page (1440 × 900 @2x)
bun run serve                     # http://localhost:4173/banner/ (add ?tune for sliders)
```

`render`, `ambient` and `record` also need `ffmpeg` (with libsvtav1 for AVIF) and libwebp's
`img2webp` / `cwebp` (`brew install ffmpeg webp`). On a new machine, install the browser once with
`bunx playwright-core install chromium-headless-shell`. `bun tools/render.ts --gif` also
writes a GIF of the loop to `preview/` for comparison.

The plate, the grade, the provisional logos and the link SVGs are committed, so a render
doesn't need Python. Rerun them only when what they're made from changes (`pip install numpy
scipy pillow opencv-python-headless fonttools brotli`):

```bash
python3 tools/make_plate.py reference/mockup.webp assets/plate.png --debug preview/
python3 tools/extract_logos.py reference/mockup.webp assets/plate.png assets/logos/
python3 tools/grade_plate.py assets/plate.png assets/plate-ember.png --debug preview/grade/
python3 tools/make_links.py                 # ../assets/links/*.svg
```

After a new grade, rerun `bun run render:still` and the ambient loop.

## The ambient README loop (`ambient.js`)

GitHub can't run the cursor effect, so the README loop animates on its own: the ASCII rows
under the solid letters keep evolving (characters cross-fade on independent 0.3–2.5 s
schedules, flicker slightly, occasionally fade out and back, a small cluster dissolves and
rebuilds now and then, a few specks drift down), while the clouds' tone shifts a few pixels
under a fixed halftone screen, individual dots breathe, the sun's reflection glints and the
horizon glow swells. The solid letters, ruins, hills, foreground, subtitle and logos never
change. Every motion is periodic in the loop length, so the last frame flows into the first.

```bash
bun run ambient                              # subtle, balanced, expressive → preview/ambient/
bun tools/ambient.ts balanced --T 16 --fps 20 --crf 34
open http://localhost:4173/banner/preview/ambient/   # side-by-side at profile width (bun run serve)
```

The three intensities are `PRESETS` at the top of `ambient.js` (character-swap share and
intervals, flicker, fade-outs, clusters, drifting specks, cloud shift, dot breathing, water
ripple and glint, horizon swell). The loop is encoded as animated AVIF: AV1 compresses frame
to frame, which matters when the whole sky moves a little. For the balanced loop it came out
at 3.1 MB against 4.7 MB for animated WebP, and held the clouds at 35 dB PSNR where WebP
dropped to 29 dB (worse than the motion itself).

## Tune the effect

Open `http://localhost:4173/banner/?tune` (or press **T**) for live sliders, then **copy
config** and paste the values into `effect` in `DEFAULTS` (`banner.js`). Every knob:

| knob | default | what it does |
|---|---|---|
| `radius` | 78 | cursor influence radius, in mockup pixels (the banner is 2000 wide) |
| `falloff` | 1.7 | how soft the edge of the disturbance is; higher = smaller, softer core |
| `strength` | 1 | how hard glyphs are pushed away from the cursor |
| `push` | 0.72 | share of the radius that pushes; the rim only turns solid into glyphs |
| `stiffness` | 46 | spring pulling each glyph back to its home cell |
| `damping` | 8.5 | how quickly glyph motion settles (low = wobbly) |
| `density` | 1.6 | glyph grid density inside the solid letters (1 = same grid as the resting rows) |
| `glyphSize` | 1 | glyph scale |
| `opacityFalloff` | 1 | how quickly uncovered glyphs fade toward the edge of the radius |
| `heal` | 0.5 | seconds for a disturbance to heal; this is the trail length |
| `scramble` | 15 | character swaps per second while disturbed |
| `drag` | 1.6 | how much glyphs are swept along the cursor's direction |
| `jitter` | 110 | shimmer while disturbed |
| `dust` | 0.55 | short-lived specks that peel off fast moves (0 = off) |

The scripted cursor for the animated README loop is `PATH` and `TIMELINE` in
`tools/render.ts` (design pixels, seconds). Rerun `bun run render` after any change.

The resting look of the lettering is `profile` and `ascii` in `DEFAULTS`: where the solid
ends, the pixel grid, the tiny glyphs, the three glyph rows and the residue under the
baseline. Those values were calibrated band by band against the mockup's brightness, so
change them with `preview/compare-mockup-vs-render.png` open.

## Swapping in the official logos

The two logos are lifted from the AI mockup and are **not** the official marks. When you have
the official files (SVG or a large PNG, any colour), drop them in `assets/logos/` and edit
`logos` in `DEFAULTS`:

```js
logos: [
  { src: 'assets/logos/uwaterloo.svg', x: 739, y: 452, w: 225, h: 55, treatment: 'mono-halftone' },
  { src: 'assets/logos/laurier.svg',   x: 1036, y: 446, w: 222, h: 61, treatment: 'mono-halftone' },
],
```

`mono` (the current setting) recolours the mark to `color.logo`, a soft off-white;
`mono-halftone` also screens it with the same ~3 px dot as the photograph. Keep `h` similar (the two marks are
balanced by eye, not by equal box sizes) and keep the aspect ratio of each file. Then run
`bun run render` and delete the two `*-provisional.png` files. The plate under the logos is
already clean, so nothing else needs regenerating.

## Putting the interactive version online (not done; needs your go-ahead)

`banner/` is a static site with relative paths. Options:

- **GitHub Pages**: Settings → Pages → deploy from `main`, folder `/ (root)`. The banner is
  then at `https://daniyalmughal1.github.io/DaniyalMughal1/banner/`.
- **Portfolio**: copy `banner.js` and `assets/` next to a page and call
  `HalftoneBanner.create(canvas, overrides, '/path/to/banner/').then(b => b.start())`.
  The page needs to be served over http(s), because browsers won't load the web fonts from
  `file://`.

Once it's live, the README image can link to it (put `<a href="…">` on its own line before
`<picture>` and `</a>` on its own line after; on one line GitHub's parser breaks the picture).

## How it works

**Background.** `make_plate.py` erases the lettering from the mockup instead of rebuilding the
landscape: it masks the letters (fitted font outlines plus their dark halo), the subtitle, the
logos and the scattered glyphs, fills the holes with a depth-adaptive smooth estimate of the
sky, then copies the mockup's own ~3 px halftone grain back in from nearby clean blocks. About
18 % of pixels are rebuilt, almost all of them dark sky that sits under the name anyway.

**Palette.** `grade_plate.py` turns that blue night into charcoal with sunset light, layer by
layer rather than with a filter. A red-filtered black and white makes the blue sky dark and
keeps the clouds' form. Each layer (sky, clouds, sea, land) has its own tone curve. The ~3 px
halftone screen is carried as a relative modulation, so the dots survive in the darkest sky.
Warmth is treated as light from a low sun on the horizon: it lands on cloud edges, the
horizon haze, the sea under the sun and the lit faces of the ruins and bushes, in proportion
to how bright each pixel is. Shadows stay neutral. Lit pixels blend toward copper and pale
to cream at the very top. Only the sun core and glints lean toward the portfolio accent
(#FF7A17). The lettering is `color` in `DEFAULTS`: off-white ink (#EAEAEA), a dimmer ash for
variety, and a muted copper for a small share of glyphs (`ascii.copper`, rising toward the
bottom of the dissolve). That pick hashes each glyph's phase, so the characters themselves
didn't change.

**Type.** The name is Inter Display ExtraBold at 199.3 px with Inter's square-punctuation set
(ss07, square i-dot) baked in, which matched the mockup's letter outlines best of eight
candidates (per-letter nudges of a few pixels are in `name.nudges`). The subtitle is Geist
Mono Light: it spans 718–1278 px against the mockup's 718–1279. Glyphs are Departure Mono,
an 11 px grid font, drawn dot by dot so they stay crisp at any size.

**Lettering, top to bottom.** Solid → a 3 px pixel grid whose gaps widen → three rows of tiny
glyphs → three rows of dot-matrix glyphs clipped to the letter shapes → sparse residue under
the baseline, plus a few strays. That resting picture is baked into one bitmap.

**Interaction.** Every glyph cell inside the letters is also a particle with a home position;
cells in the solid part are latent (invisible). The cursor writes energy into a coarse field
that heals over `heal` seconds. Where there is energy, the baked letters are cut away
(`destination-out` with the upscaled field, so the edge is feathered) and the particles there
are drawn live: pushed from the cursor, dragged along its motion, scrambling through
`. : ; + - = * # % @ / \ 0 1 x`, then springing home and resolving to their own character.
When the energy is gone they sit exactly on their baked twins, so the hand-back is invisible.
A cursor that stops moving lets the letters rebuild under it.

**Cost.** Only the dirty rectangle around the disturbance is redrawn, and the loop stops
completely when nothing moves, when the banner is off-screen and when the tab is hidden.
`prefers-reduced-motion` gets the still frame and no animation. In headless Chromium with
software rendering (a worst case), drawing takes about 4.5 ms a frame at 1440 px wide on a 2×
screen and 1.3 ms at 1×.

## README formats

GitHub sanitises READMEs: no scripts, canvases, iframes or `<video>`, so the interactive
version can't run there. What it does keep, checked through GitHub's own Markdown API and the
live profile page:

- `<picture>` with `<source media>`: `(prefers-reduced-motion: reduce)` picks the still.
- Relative `src` / `srcset` paths are rewritten to `raw.githubusercontent.com`, which serves
  `.webp` as `image/webp` (and `.avif`, `.gif`, `.png` with their own types).
- GIFs get GitHub's play/pause control; other formats just autoplay.
- `<source media="(prefers-color-scheme: dark)">` follows the viewer's GitHub theme. The nav
  links use it: GitHub drops any colour on a real link, so each link is a small SVG of the
  word (Geist Sans outlines, `tools/make_links.py`) inside its `<a>`, with a lighter orange
  for the dark theme and a deeper one that keeps 4.5:1 on white. `align="absmiddle"` keeps
  the words level with the text "·" between them.

The README loop is animated AVIF (see the ambient section above for why): the `<picture>` has
a `type="image/avif"` source, and browsers without AVIF get the still. For the earlier
cursor-sweep loop, where only the lettering changes, the same 220 frames came out at 1.8 MB
as animated WebP q90 and 2.8 MB as GIF (256 colours, frame-diff). Both keep the halftone texture (PSNR ~37 dB on the first frame); the GIF's palette
dithers the sunset gradient a little. WebP is smaller, closer to the source and supported by
every current browser, so that loop used it. GitHub adds a pause button only to GIFs.
