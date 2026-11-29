"""Build the text-free background plate from the approved mockup.

The mockup (reference/mockup.webp) already has the exact landscape we want, so instead of
re-creating it we erase the name, subtitle and logos and fill the holes:

  1. mask   the mockup's own lettering, found two ways: the fitted font outlines (letters,
            plus the dark halo the mockup draws around them) and bright-glyph detection on
            dark sky (the scattered ASCII residue). Cloud areas only use the outlines.
  2. tone   depth-adaptive normalised convolution: a smooth estimate of the surrounding
            sky, with a wider kernel the deeper a pixel sits inside a hole
  3. grain  the mockup's ~3 px halftone grain is copied back in from unmasked pixels
            straight above/below (71 px steps stay close to the screen's phase), scaled to
            the local grain strength so dark sky stays quiet and clouds stay textured

The geometry below is measured from the mockup (see banner/README.md, "How the type was
matched"); it is NOT the renderer config, which you can change freely without touching this.

Usage:  python3 tools/make_plate.py reference/mockup.webp assets/plate.png [--debug DIR]
Needs:  numpy scipy opencv-python-headless pillow   (one-off; the banner itself needs none)
"""
import sys, os
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter, distance_transform_edt, binary_dilation, binary_closing

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.join(HERE, '..', 'assets', 'fonts')
src, dst = sys.argv[1], sys.argv[2]
debug = sys.argv[sys.argv.index('--debug') + 1] if '--debug' in sys.argv else None

img = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
H, W, _ = img.shape
R, G, B = img[..., 0], img[..., 1], img[..., 2]
Rmed = cv2.medianBlur(img[..., 0].astype(np.uint8), 31).astype(np.float32)

def rect(x0, y0, x1, y1):
    m = np.zeros((H, W), bool); m[y0:y1, x0:x1] = True; return m

def text_mask(font_file, size, text, x0, cap_top, track, nudges=None, cap_char='D'):
    f = ImageFont.truetype(os.path.join(FONTS, font_file), size)
    im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im)
    y = cap_top - f.getbbox(cap_char)[1]
    for i, ch in enumerate(text):
        x = x0 + f.getlength(text[:i]) + i * track + (nudges[i] if nudges else 0)
        d.text((x, y), ch, font=f, fill=255)
    return np.asarray(im) > 60

# --- 1. mask -------------------------------------------------------------------------
NAME = dict(font_file='InterDisplay-ExtraBold-ss07.woff2', size=199.3, text='Daniyal Mughal',
            x0=306, cap_top=154, track=-2.12, nudges=[-5, -2, -1, 0, 4, -1, 1, 0, 4, 1, -1, -1, 0, 1])
SUB = dict(font_file='GeistMono-Light.woff2', size=25.5, text='GTM Engineer Intern @ Slashy (YC S25)',
           x0=718, cap_top=388, track=0, cap_char='G')

name_r = rect(95, 100, 1812, 400)
cloud_r = rect(1545, 0, W, 238) | rect(0, 0, 560, 150)      # textured cloud: outlines only
sub_r = rect(700, 374, 1300, 422)
logo_r = rect(745, 436, 1258, 508)

letters = binary_dilation(text_mask(**NAME), np.ones((3, 3)), iterations=7)
glyph = (R > 90) & (R - Rmed > 30) & (Rmed < 85)
faint = rect(95, 296, 1812, 400) & (R > 55) & (R - Rmed > 18) & (Rmed < 70)   # residue rows under the name
m_name = letters | (name_r & ~cloud_r & binary_dilation(glyph | faint, np.ones((3, 3)), iterations=3))
m_name |= rect(1732, 238, 1806, 300) & binary_dilation((R > 120) & (R - Rmed > 25), np.ones((3, 3)), iterations=3)   # strays right of the 'l', on cloud

m_sub = binary_dilation(text_mask(**SUB), np.ones((3, 3)), iterations=4)
m_sub |= sub_r & binary_dilation((R - Rmed > 22), np.ones((3, 3)), iterations=2)

m_logo = logo_r & (R > 55) & (R - Rmed > 16)
m_logo = binary_dilation(binary_closing(m_logo, np.ones((9, 9))), np.ones((3, 3)), iterations=3) & rect(740, 432, 1262, 510)

mask = m_name | m_sub | m_logo
keep = ~mask

# --- 2. tone -------------------------------------------------------------------------
dist = distance_transform_edt(mask)
sigmas = [1.5, 3, 6, 12, 24, 48, 96]
w = keep.astype(np.float32)
E = []
for s in sigmas:
    den = np.maximum(gaussian_filter(w, s), 1e-6)
    E.append(np.stack([gaussian_filter(img[..., c] * w, s) for c in range(3)], -1) / den[..., None])
E = np.stack(E)
logt = np.log2(np.clip(dist * 0.8, sigmas[0], sigmas[-1]) / sigmas[0])
i0 = np.clip(np.floor(logt).astype(int), 0, len(sigmas) - 2)
fr = np.clip(logt - i0, 0, 1)[..., None]
pick = lambda i: np.take_along_axis(E, i[None, ..., None].repeat(3, -1), 0)[0]
tone = np.where(mask[..., None], pick(i0) * (1 - fr) + pick(i0 + 1) * fr, img)

# --- 3. grain ------------------------------------------------------------------------
# Patch copy in 12 px bands: every masked run in a band (split into <=240 px chunks) takes
# the nearest fully-clean block of the same size, shifted by multiples of the ~3 px screen
# pitch, preferring the same rows (the sky is a horizontal gradient). Blocks keep the 2-D
# dot structure intact; amplitude is rescaled to the local grain strength.
lowpass = np.stack([gaussian_filter(img[..., c], 2.2) for c in range(3)], -1)
grain = img - lowpass
amp = np.sqrt(gaussian_filter((grain ** 2).mean(-1) * w, 18) / np.maximum(gaussian_filter(w, 18), 1e-6))
sat = np.pad(mask.astype(np.int32), ((1, 0), (1, 0))).cumsum(0).cumsum(1)
def masked_count(y0, y1, x0, x1):
    return sat[y1, x1] - sat[y0, x1] - sat[y1, x0] + sat[y0, x0]
BAND, CHUNK = 12, 120
dys = sorted({0} | {d * sgn for d in range(12, 300, 12) for sgn in (1, -1)}, key=abs)
gfill = np.zeros_like(grain)
for y0 in range(0, H, BAND):
    y1 = min(H, y0 + BAND)
    cols = mask[y0:y1].any(0)
    if not cols.any():
        continue
    edges = np.diff(np.concatenate([[0], cols.view(np.int8), [0]]))
    runs = []
    for a, b in zip(np.nonzero(edges == 1)[0], np.nonzero(edges == -1)[0]):
        n = int(np.ceil((b - a) / CHUNK))
        cuts = np.linspace(a, b, n + 1).astype(int)
        runs += list(zip(cuts[:-1], cuts[1:]))
    for a, b in runs:
        L = b - a; hit = None
        for tol in (0, int(0.04 * (y1 - y0) * L)):     # clean block first, then nearly clean
          if hit: break
          for dy in dys:
            if y0 + dy < 0 or y1 + dy > H:
                continue
            k0 = int(np.ceil((L + 2) / 3)) if dy == 0 else 0
            for k in range(k0, k0 + 120):
                for dx in (3 * k, -3 * k):
                    if a + dx < 0 or b + dx > W:
                        continue
                    if masked_count(y0 + dy, y1 + dy, a + dx, b + dx) <= tol:
                        hit = (dy, dx); break
                if hit: break
            if hit: break
        if hit is None:
            continue
        dy, dx = hit
        src = grain[y0 + dy:y1 + dy, a + dx:b + dx]
        r = np.clip(amp[y0:y1, a:b] / np.maximum(amp[y0 + dy:y1 + dy, a + dx:b + dx], 1e-3), 0.6, 1.4)
        ok = ~mask[y0 + dy:y1 + dy, a + dx:b + dx]
        gfill[y0:y1, a:b] = np.where(ok[..., None], src * r[..., None], 0)
out = tone + np.where(mask[..., None], gfill, 0)
soft = gaussian_filter(mask.astype(np.float32), 0.8)[..., None]
out = np.clip(img * (1 - soft) + out * soft, 0, 255).astype(np.uint8)
Image.fromarray(out).save(dst, optimize=True)
print('plate ->', dst, f'({mask.mean()*100:.1f}% of pixels rebuilt)')
if debug:
    os.makedirs(debug, exist_ok=True)
    Image.fromarray((mask * 255).astype(np.uint8)).save(os.path.join(debug, 'plate_mask.png'))
