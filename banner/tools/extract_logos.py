"""PROVISIONAL: lift the two university logos out of the mockup as white-on-transparent PNGs.

These are the AI mockup's renditions, not the official marks. Replace them with the official
assets (see banner/README.md, "Swapping in the official logos") as soon as you have them.

alpha is recovered by un-blending against the clean plate:  obs = a*white + (1-a)*bg
Usage: python3 tools/extract_logos.py reference/mockup.webp assets/plate.png assets/logos/
"""
import sys, os, json
import numpy as np
from PIL import Image
mock = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(np.float32)
plate = np.asarray(Image.open(sys.argv[2]).convert('RGB')).astype(np.float32)
out = sys.argv[3]; os.makedirs(out, exist_ok=True)
WHITE = np.array([242, 240, 245], np.float32)
# per-channel un-blend, weighted toward the channels with the most headroom (R, G)
den = np.maximum(WHITE - plate, 1)
a = np.clip(((mock - plate) / den * (den / den.sum(-1, keepdims=True))).sum(-1), 0, 1)
a = np.clip((a - 0.14) / 0.80, 0, 1)          # knee: drops the inpainting noise floor
boxes = {'waterloo': (735, 440, 982, 507), 'laurier': (1022, 440, 1258, 507)}
meta = {}
for name, (x0, y0, x1, y1) in boxes.items():
    sub = a[y0:y1, x0:x1]
    ys, xs = np.nonzero(sub > 0.3)
    bx0, by0 = max(0, xs.min() - 3), max(0, ys.min() - 3)
    bx1, by1 = min(sub.shape[1], xs.max() + 3), min(sub.shape[0], ys.max() + 3)
    crop = sub[by0:by1, bx0:bx1]
    rgba = np.zeros(crop.shape + (4,), np.uint8)
    rgba[..., :3] = WHITE.astype(np.uint8); rgba[..., 3] = (crop * 255).round().astype(np.uint8)
    Image.fromarray(rgba, 'RGBA').save(os.path.join(out, f'{name}-provisional.png'), optimize=True)
    meta[name] = dict(x=int(x0 + bx0), y=int(y0 + by0), w=int(bx1 - bx0), h=int(by1 - by0))
# the divider: brightest column between the two marks
col = a[445:505, 985:1015].mean(0); cx = 985 + int(col.argmax())
rows = np.nonzero(a[440:512, cx] > 0.25)[0]
meta['divider'] = dict(x=cx, y0=int(440 + rows.min()), y1=int(440 + rows.max() + 1))
print(json.dumps(meta))
