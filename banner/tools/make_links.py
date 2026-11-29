"""Draw the README's nav links as small orange SVGs (GitHub strips colour from real links).

    python3 tools/make_links.py            → ../assets/links/*.svg

Each word is Geist Sans (the portfolio's sans) turned into outlines, so nothing depends on
fonts being available, with the font's own kerning applied. Two colours per link: GitHub
shows `-dark.svg` on its dark theme and `-light.svg` on its light theme through a <picture>
in README.md. Every image is the same height with the lowercase centred in it, and README.md
sets them with align="absmiddle", so the words sit level with the plain-text "·" separators
between them. Colours and sizes are in P.

Needs fontTools (`pip install fonttools brotli`).
"""
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
FONT = HERE.parent / 'assets' / 'fonts' / 'GeistSans-Regular-links.woff2'
OUT = HERE.parent.parent / 'assets' / 'links'

LINKS = [('portfolio', 'Portfolio'), ('linkedin', 'LinkedIn'), ('covalent', 'Covalent')]
P = {
    'size': 16.5,            # font size, css px (GitHub's body text is 16)
    'height': 26,            # image height, shared by every link
    'baseline': 17.4,        # baseline y: puts the middle of the lowercase at the image's centre
    'pad': 1,                # side padding
    'underline': {'offset': 4.2, 'thickness': 1.2},   # below the baseline
    'dark':  {'text': '#E5925C', 'line': '#C46A3C', 'line_alpha': 0.85},   # on #0d1117
    'light': {'text': '#A84B17', 'line': '#C4642F', 'line_alpha': 0.7},    # on #ffffff
}


def subset_font(src):
    """Keep only the glyphs the links use (with kerning): run once with the full Geist Sans 400."""
    f = TTFont(src)
    opts = Options(); opts.layout_features = ['kern']; opts.flavor = 'woff2'
    s = Subsetter(opts); s.populate(text=''.join(w for _, w in LINKS)); s.subset(f)
    f.flavor = 'woff2'; f.save(FONT)


def kern(gpos, a, b):
    """Pair adjustment for glyphs a, b from the 'kern' feature, the way a shaper finds it."""
    for fr in gpos.FeatureList.FeatureRecord:
        if fr.FeatureTag != 'kern':
            continue
        for idx in fr.Feature.LookupListIndex:
            lk = gpos.LookupList.Lookup[idx]
            for st in lk.SubTable:
                if lk.LookupType == 9:
                    st = st.ExtSubTable
                if getattr(st, 'LookupType', 2) != 2 or a not in st.Coverage.glyphs:
                    continue
                if st.Format == 1:
                    for pv in st.PairSet[st.Coverage.glyphs.index(a)].PairValueRecord:
                        if pv.SecondGlyph == b:
                            return getattr(pv.Value1, 'XAdvance', 0) or 0
                else:   # class-based: once the first glyph is covered, this subtable decides
                    v = st.Class1Record[st.ClassDef1.classDefs.get(a, 0)].Class2Record[st.ClassDef2.classDefs.get(b, 0)].Value1
                    return getattr(v, 'XAdvance', 0) or 0
    return 0


def word_path(font, text):
    gs, cmap, hmtx = font.getGlyphSet(), font.getBestCmap(), font['hmtx']
    gpos = font['GPOS'].table
    upm = font['head'].unitsPerEm
    k = P['size'] / upm
    names = [cmap[ord(c)] for c in text]
    pen = SVGPathPen(gs, ntos=fmt)
    x = 0
    for i, g in enumerate(names):
        # font units → css px, y flipped, baseline at P['baseline']
        gs[g].draw(TransformPen(pen, (k, 0, 0, -k, P['pad'] + x * k, P['baseline'])))
        x += hmtx[g][0] + (kern(gpos, g, names[i + 1]) if i + 1 < len(names) else 0)
    bp = BoundsPen(gs)
    gs[names[0]].draw(bp)
    left = bp.bounds[0] * k if bp.bounds else 0
    return pen.getCommands(), x * k, left


def fmt(v):
    return f'{v:.2f}'.rstrip('0').rstrip('.')


def link_svg(path, width, theme, label):
    c, u = P[theme], P['underline']
    w = width + 2 * P['pad']
    y = P['baseline'] + u['offset']
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{fmt(w)}" height="{P["height"]}" '
            f'viewBox="0 0 {fmt(w)} {P["height"]}" role="img" aria-label="{label}">'
            f'<path fill="{c["text"]}" d="{path}"/>'
            f'<rect x="{fmt(P["pad"])}" y="{fmt(y)}" width="{fmt(width)}" height="{fmt(u["thickness"])}" '
            f'fill="{c["line"]}" fill-opacity="{c["line_alpha"]}"/></svg>\n')


def main():
    import sys
    if len(sys.argv) > 1:          # path to the full Geist Sans 400: refresh the committed subset
        subset_font(sys.argv[1])
    font = TTFont(FONT)
    OUT.mkdir(parents=True, exist_ok=True)
    for slug, word in LINKS:
        path, width, _ = word_path(font, word)
        for theme in ('dark', 'light'):
            (OUT / f'{slug}-{theme}.svg').write_text(link_svg(path, width, theme, word))
    print('links  →', OUT, sorted(p.name for p in OUT.iterdir()))


if __name__ == '__main__':
    main()
