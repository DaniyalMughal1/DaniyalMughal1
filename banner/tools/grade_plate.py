"""Grade the landscape plate from the original blue night into charcoal with sunset light.

    python3 tools/grade_plate.py assets/plate.png assets/plate-ember.png [--debug preview/]

Not a hue rotation or a colour filter. The plate is split into what it is made of and each
part gets its own treatment:

  structure   a black-and-white conversion with a red filter (blue sky goes dark, white
              clouds stay bright), so the night sky becomes charcoal and the clouds keep form
  tone        the low-pass of that, through one tone curve per layer (sky, clouds, sea, land)
  grain       the plate's own ~3 px halftone screen, kept as a *relative* modulation of the
              tone, so dots survive in the darkest sky instead of being crushed with it
  light       a low sun on the horizon (SUN). Warmth is light, not paint: it lands on what
              the sun would light (cloud edges, the horizon haze, the sea under the sun, the
              lit faces of the ruins and bushes) and scales with how bright that pixel is,
              so shadows stay neutral charcoal. Where the blue plate already had warm sunset
              light (the reflection, the right-hand ruins) that warmth carries over too.
  colour      neutral charcoal for everything unlit; lit pixels blend toward a copper ramp
              that desaturates to pale peach at the very top; only the hottest few pixels
              (sun core, glints) reach the portfolio's #FF7A17

Every number lives in P below. The masks reuse the skyline the ambient loop uses
(ambient.js SKYLINE), so the loop's moving regions line up with the graded ones.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

P = {
    # ---- palette (sRGB) -----------------------------------------------------------------
    'black': 13,                         # floor of the darkest sky (#0D0D0D before grain)
    'copper': (1.50, 0.83, 0.52),        # lit hue as a multiple of luma (≈ #C36C44 at luma 130)
    'cream': (1.10, 0.99, 0.86),         # what the copper pales to at the very top (not neutral white)
    'accent': (1.62, 0.78, 0.22),        # #FF7A17 / luma, the portfolio accent: hottest pixels only
    'peach_at': 0.62,                    # tone where the copper starts paling toward cream
    # ---- structure: red-filtered black and white ----------------------------------------
    'mix': (0.50, 0.40, 0.10),           # R, G, B weights
    'grain_sigma': 2.2,                  # low-pass radius that separates tone from the screen
    # ---- tone: out = black + k * (in - x0) ** g, per layer (in and out are 0..255) -------
    'tone': {
        'sky':   {'x0': 12, 'k': 0.135, 'g': 1.27},
        'cloud': {'x0': 12, 'k': 0.145, 'g': 1.27},
        'sea':   {'x0': 12, 'k': 0.130, 'g': 1.29},
        'land':  {'x0': 10, 'k': 0.150, 'g': 1.25},
    },
    'grain': {'sky': 0.85, 'cloud': 0.95, 'sea': 0.9, 'land': 1.0},   # share of the screen kept
    # ---- light --------------------------------------------------------------------------
    'sun': (700, 557),                   # design px, measured on the plate (brightest horizon)
    'lit': {'sky': 0.2, 'cloud': 0.72, 'sea': 0.9, 'land': 0.75},   # how much each layer takes the light
    'lit_from': (0.16, 0.50),            # tone range over which lit pixels go from neutral to fully warm
    'horizon': {'height': 42, 'width': 380, 'amount': 0.5, 'lift': 6},   # warm haze above the sea line
    'line': {'height': 7, 'width': 260, 'amount': 0.6, 'lift': 34},      # the bright sliver right on the sea line
    'reflection': {'width': 48, 'amount': 0.8, 'lift': 1.45},   # the sun's column on the water
    'carry': 0.5,                        # how much of the blue plate's own sunset warmth carries over
    'hot': {'from': 0.62, 'amount': 0.55},   # tone above which the sun zone takes the accent
    'max_sat': 0.78,                     # cap on copper strength (1 = as saturated as the hue)
}

SKYLINE = [(0, 486), (130, 486), (250, 486), (330, 538), (600, 556), (1000, 552), (1300, 534),
           (1580, 528), (1690, 448), (1745, 418), (1850, 418), (1905, 452), (2000, 436)]


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def masks(h, w, lum_wide):
    Y, X = np.mgrid[0:h, 0:w].astype(np.float32)
    xs, ys = zip(*SKYLINE)
    sky_y = np.interp(np.arange(w), xs, ys)[None, :]
    sky = smoothstep(sky_y + 6, sky_y - 10, Y)
    cloud = sky * smoothstep(62, 125, lum_wide) * smoothstep(525, 470, Y)
    left, right = 330 + (Y - 560) * 1.2, 1600 - (Y - 560) * 2.8
    sea = (1 - sky) * smoothstep(554, 566, Y) * smoothstep(left, left + 18, X) * smoothstep(right, right - 24, X)
    land = np.clip(1 - sky - sea, 0, 1)
    cloud = np.minimum(cloud, sky)
    sky_only = sky - cloud
    return {'sky': sky_only, 'cloud': cloud, 'sea': sea, 'land': land, 'X': X, 'Y': Y, 'sky_y': sky_y}


def tone(x, t):
    return P['black'] + t['k'] * np.maximum(x - t['x0'], 0) ** t['g']


def grade(src):
    a = src.astype(np.float32)
    h, w = a.shape[:2]
    mr, mg, mb = P['mix']
    L = mr * a[..., 0] + mg * a[..., 1] + mb * a[..., 2]
    low = gaussian_filter(L, P['grain_sigma'])
    # the screen as relative modulation, measured on all three channels (the blue plate keeps
    # most of its dot structure in G and B, which the red filter would otherwise throw away)
    S = a.mean(2)
    S_low = gaussian_filter(S, P['grain_sigma'])
    rel = np.clip((S - S_low) / (S_low + 6), -0.9, 1.6)

    lum_low = gaussian_filter(0.3 * a[..., 0] + 0.59 * a[..., 1] + 0.11 * a[..., 2], 2)
    m = masks(h, w, gaussian_filter(lum_low, 6))
    layers = ('sky', 'cloud', 'sea', 'land')

    V = sum(m[k] * tone(low, P['tone'][k]) for k in layers)
    G = sum(m[k] * P['grain'][k] for k in layers)
    X, Y = m['X'], m['Y']
    sx, sy = P['sun']

    # warm haze above the sea line: strongest at the sun, fading up and to the sides
    hz = P['horizon']
    above = np.clip(m['sky_y'] - Y, 0, None)
    haze = np.exp(-(above / hz['height']) ** 2) * np.exp(-((X - sx) / hz['width']) ** 2) * (m['sky'] + m['cloud'])
    ln = P['line']
    line = np.exp(-(above / ln['height']) ** 2) * np.exp(-((X - sx) / ln['width']) ** 2) * (m['sky'] + m['cloud'])
    haze = np.clip(haze + ln['amount'] * line, 0, 1.5)
    V = V + hz['lift'] * haze + ln['lift'] * line
    # the sun's column on the water reads a little brighter than the open sea
    col = m['sea'] * np.exp(-((X - sx) / P['reflection']['width']) ** 2)
    V = V * (1 + (P['reflection']['lift'] - 1) * col)

    V = V * (1 + G * rel)
    v = np.clip(V / 255, 0, 1)
    vlow = np.clip(V / (1 + G * rel) / 255, 0, 1)

    # light: what the low sun reaches, scaled by how bright it is there
    lit = sum(m[k] * P['lit'][k] for k in layers)
    lit_tone = smoothstep(P['lit_from'][0], P['lit_from'][1], vlow)
    refl = m['sea'] * np.exp(-((X - sx) / P['reflection']['width']) ** 2) * P['reflection']['amount']
    srcwarm = smoothstep(-0.30, 0.12, (a[..., 0] - a[..., 2]) / (a[..., 0] + a[..., 2] + 20))
    srcwarm = gaussian_filter(srcwarm, 3) * smoothstep(0.08, 0.3, vlow)
    warm = lit * lit_tone + hz['amount'] * haze + refl + P['carry'] * srcwarm
    warm = np.clip(warm, 0, P['max_sat'])

    # copper ramp: full copper through the mids, paling toward peach at the top
    pale = smoothstep(P['peach_at'], 1.0, v)
    sat = warm
    hue = np.array(P['copper'], np.float32)[None, None] * (1 - pale[..., None]) + np.array(P['cream'], np.float32) * pale[..., None]
    # the hottest pixels in the sun zone lean to the portfolio accent
    hot = smoothstep(P['hot']['from'], 0.9, vlow) * (refl / max(P['reflection']['amount'], 1e-6) + haze) * P['hot']['amount']
    hot = np.clip(hot, 0, 1)[..., None]
    hue = hue * (1 - hot) + np.array(P['accent'], np.float32) * hot
    mult = 1 + sat[..., None] * (hue - 1)
    out = V[..., None] * mult
    return np.clip(out, 0, 255).round().astype(np.uint8), {'warm': warm, 'sky': m['sky'], 'cloud': m['cloud'], 'sea': m['sea'], 'land': m['land'], 'haze': haze}


def main():
    args = sys.argv[1:]
    debug = None
    if '--debug' in args:
        i = args.index('--debug'); debug = Path(args[i + 1]); del args[i:i + 2]
    src, dst = args
    im = np.asarray(Image.open(src).convert('RGB'))
    out, dbg = grade(im)
    Image.fromarray(out).save(dst, optimize=True)
    print('graded →', dst)
    if debug:
        debug.mkdir(parents=True, exist_ok=True)
        for k, v in dbg.items():
            Image.fromarray((np.clip(v, 0, 1) * 255).astype(np.uint8)).save(debug / f'grade-{k}.png')
        print('masks  →', debug)


if __name__ == '__main__':
    main()
