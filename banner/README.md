# the banner

The profile header: the approved halftone landscape with the name dissolving into ASCII. One
renderer (`banner.js`, plain Canvas 2D, no dependencies) draws all three versions, so they
can't drift apart:

```
assets/banner.webp          README default: animated loop, 2000 × 667, ~1.8 MB, 8.8 s, seamless
assets/banner-still.webp    README for visitors with reduced motion: the resting frame, ~0.5 MB
assets/banner.png           the resting frame, lossless (the high-res master still)
banner/index.html           interactive version: real cursor, GitHub Pages / portfolio ready
banner/banner.js            the renderer + effect (everything tunable lives in DEFAULTS)
banner/assets/plate.png     the mockup's landscape with the lettering removed
banner/assets/logos/        PROVISIONAL logos lifted from the mockup (replace, see below)
banner/assets/fonts/        Inter Display ExtraBold, Geist Mono Light, Departure Mono (OFL)
banner/reference/           the approved mockup, kept as the visual source of truth
banner/tools/               plate + logo extraction, renderer, previews, recording, benchmark
banner/preview/             local review output (git-ignored)
```

## Regenerate

```bash
cd banner
bun install                       # playwright-core only (headless Chromium for rendering)
bun run render                    # ../assets/banner.{png,webp} + banner-still.webp (~40 s)
bun run preview                   # README as GitHub renders it: desktop/mobile × light/dark
bun run record                    # preview/interactive-demo.mp4 with a scripted mouse
bun run bench                     # frame times for the interactive page (1440 × 900 @2x)
bun run serve                     # http://localhost:4173/banner/ (add ?tune for sliders)
```

`render` and `record` also need `ffmpeg` and libwebp's `img2webp` / `cwebp`
(`brew install ffmpeg webp`). On a new machine, install the browser once with
`bunx playwright-core install chromium-headless-shell`. `bun tools/render.ts --gif` also
writes a GIF of the loop to `preview/` for comparison.

The plate and the provisional logos are one-off extractions from the mockup and are already
committed. Only rerun them if the mockup changes (`pip install numpy scipy pillow
opencv-python-headless`):

```bash
python3 tools/make_plate.py reference/mockup.webp assets/plate.png --debug preview/
python3 tools/extract_logos.py reference/mockup.webp assets/plate.png assets/logos/
```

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

`mono-halftone` recolours the mark to the banner's off-white and screens it with the same
~3 px dot as the photograph; `mono` skips the dots. Keep `h` similar (the two marks are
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

## Why animated WebP for the README

GitHub sanitises READMEs: no scripts, canvases, iframes or `<video>`, so the interactive
version can't run there. What it does keep, checked through GitHub's own Markdown API and the
live profile page:

- `<picture>` with `<source media>`: `(prefers-reduced-motion: reduce)` picks the still.
- Relative `src` / `srcset` paths are rewritten to `raw.githubusercontent.com`, which serves
  `.webp` as `image/webp` (and `.avif`, `.gif`, `.png` with their own types).
- GIFs get GitHub's play/pause control; other formats just autoplay.

Encoding the same 220 frames: animated WebP q90 is 1.8 MB, GIF (256 colours, frame-diff) is
2.8 MB. Both keep the halftone texture (PSNR ~37 dB on the first frame); the GIF's palette
dithers the sunset gradient a little. WebP is smaller, closer to the source and supported by
every current browser, so it's the default. If you'd rather have
GitHub's pause button, swap in `preview/banner.gif` from `bun tools/render.ts --gif`.
