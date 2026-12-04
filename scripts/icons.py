#!/usr/bin/env python3
"""Icons for the whole app: Google's Material Symbols, Rounded (Apache 2.0), cut down to the icons the app uses.

Material 3 Expressive asks for one icon style, filled icons for selected things, optical size matched to the icon's
size, and a lower grade (-25) for light icons on dark backgrounds to cut glare. So this builds two fonts:
  src/icons.woff2       light mode (grade 0)
  src/icons-dark.woff2  dark mode (grade -25)
with the Fill and Optical size axes kept (weight 400), plus src/icons.map.json ({name: codepoint}).

The app shows them two ways:
  * Every emoji in src/icons.json "emoji" draws as its Material icon wherever it appears in the app's text, in the
    text's colour, so it follows light and dark mode. The emoji itself stays in the text (notifications, the AI and
    the tests see an emoji). Emoji that aren't listed show as normal colour emoji.
  * <Sym n="name"/> draws an icon by name; fill for selected states.
The icons are drawn 1.2x the font size and sit on the text like an emoji does.

  python3 scripts/icons.py              rebuild the fonts (after editing src/icons.json, or when the app build asks)
  python3 scripts/icons.py add a b …    add icon names used only by name (most are found by themselves: emoji map,
                                        <Sym n="…">, ICON in app.html, and "icon" in changelog.json)
Needs fonttools and brotli (pip install fonttools brotli) and npm (downloads the material-symbols package once).
Find names at https://fonts.google.com/icons (Material Symbols, Rounded).
"""
import json, os, re, subprocess, sys, tempfile, tarfile, glob
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools import subset
from fontTools.varLib import instancer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CFG = os.path.join(ROOT, 'src', 'icons.json')
PKG = 'material-symbols@0.50.0'
SHIFT = 216   # font units (of 960) the icons move down, so they sit on the text like an emoji
UPM = 800     # 960-unit icons on an 800-unit em = 1.2x the font size


def source_font():
    cache = os.path.join(tempfile.gettempdir(), 'lm-material-symbols-0.50.0', 'package', 'material-symbols-rounded.woff2')
    if not os.path.exists(cache):
        d = os.path.dirname(os.path.dirname(cache)); os.makedirs(d, exist_ok=True)
        subprocess.run(['npm', 'pack', PKG, '--silent'], cwd=d, check=True, stdout=subprocess.DEVNULL)
        with tarfile.open(glob.glob(os.path.join(d, '*.tgz'))[0]) as t: t.extractall(d, filter='data')
    return cache


def needed(cfg):
    app = open(os.path.join(ROOT, 'src', 'app.html'), encoding='utf-8').read()
    names = set(cfg.get('names', [])) | set(cfg['emoji'].values())
    names |= set(re.findall(r'<Sym\s+n="([a-z0-9_]+)"', app))
    m = re.search(r'const ICON=\{([^}]*)\}', app)
    if m: names |= set(re.findall(r":'([a-z0-9_]+)'", m.group(1)))
    cl = json.load(open(os.path.join(ROOT, 'changelog.json'), encoding='utf-8'))
    for it in cl.get('unreleased', []) + [i for r in cl.get('releases', []) for i in r.get('items', [])]:
        if it.get('icon'): names.add(it['icon'])
    return sorted(names)


def set_cmap(f, m):
    c = newTable('cmap'); c.tableVersion = 0; c.tables = []
    t4 = CmapSubtable.newSubtable(4); t4.platformID, t4.platEncID, t4.language = 3, 1, 0
    t4.cmap = {k: v for k, v in m.items() if k <= 0xFFFF}
    t12 = CmapSubtable.newSubtable(12); t12.platformID, t12.platEncID, t12.language = 3, 10, 0
    t12.cmap = dict(m)
    c.tables = [t4, t12]; f['cmap'] = c


def build(src, names, cps, emoji, grad, out):
    f = TTFont(src)
    o = subset.Options(); o.layout_features = ['*']; o.name_IDs = ['*']; o.notdef_outline = True
    o.glyph_names = True; o.recalc_bounds = True
    s = subset.Subsetter(o); s.populate(glyphs=names); s.subset(f)
    f = instancer.instantiateVariableFont(f, {'wght': 400, 'GRAD': grad})
    glyf = f['glyf']
    for gn in f.getGlyphOrder():
        g = glyf[gn]
        if g.numberOfContours > 0:
            g.coordinates.translate((0, -SHIFT)); g.recalcBounds(glyf)
    f['head'].unitsPerEm = UPM
    f['hhea'].ascent, f['hhea'].descent, f['hhea'].lineGap = 960 - SHIFT, -SHIFT, 0
    os2 = f['OS/2']
    os2.sTypoAscender, os2.sTypoDescender, os2.sTypoLineGap = 960 - SHIFT, -SHIFT, 0
    os2.usWinAscent, os2.usWinDescent = 960 - SHIFT, SHIFT
    # an empty glyph for the joiners that come with some emoji (variation selector, zero-width joiner)
    order = f.getGlyphOrder(); glyf.glyphs['zw'] = TTGlyphPen(None).glyph(); f.setGlyphOrder(order + ['zw'])
    f['hmtx']['zw'] = (0, 0)
    if 'gvar' in f: f['gvar'].variations['zw'] = []
    m = {cp: n for n, cp in cps.items()}
    for e, n in emoji.items(): m[ord(e)] = n
    m[0xFE0F] = m[0x200D] = 'zw'
    set_cmap(f, m)
    f['maxp'].numGlyphs = len(f.getGlyphOrder())
    for rec in f['name'].names:
        if rec.nameID in (1, 4, 16): rec.string = 'LM Icons'
        if rec.nameID == 6: rec.string = 'LMIcons'
    f.flavor = 'woff2'; f.save(out)
    return os.path.getsize(out)


def main():
    cfg = json.load(open(CFG, encoding='utf-8'))
    args = sys.argv[1:]
    if args[:1] == ['add']:
        cfg['names'] = sorted(set(cfg.get('names', [])) | set(args[1:]))
        open(CFG, 'w', encoding='utf-8').write(json.dumps(cfg, ensure_ascii=False, indent=1) + '\n')
    elif args: sys.exit(__doc__)
    bad = [e for e in cfg['emoji'] if len(e) != 1]
    if bad: sys.exit('icons.json: each emoji must be one character (no variation selector): ' + ' '.join(bad))
    src = source_font()
    have = set(TTFont(src).getGlyphOrder())
    names = needed(cfg)
    miss = [n for n in names if n not in have]
    if miss: sys.exit('Not in Material Symbols Rounded: ' + ', '.join(miss) + '\n(Some were renamed: auto_awesome → wand_stars, emoji_events → trophy, expand_more → keyboard_arrow_down, location_on → distance or pin_drop, smartphone → mobile.)')
    # codepoints: the font's own (private use area) where it has one, else new ones in plane 15
    cmap = TTFont(src).getBestCmap(); own = {}
    for cp, g in sorted(cmap.items()):
        if 0xE000 <= cp <= 0xF8FF and g not in own: own[g] = cp
    cps, nxt = {}, 0xF0000
    for n in names:
        if n in own: cps[n] = own[n]
        else: cps[n] = nxt; nxt += 1
    a = build(src, names, cps, cfg['emoji'], 0, os.path.join(ROOT, 'src', 'icons.woff2'))
    b = build(src, names, cps, cfg['emoji'], -25, os.path.join(ROOT, 'src', 'icons-dark.woff2'))
    json.dump({'names': cps, 'emoji': sorted(cfg['emoji'])}, open(os.path.join(ROOT, 'src', 'icons.map.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    print(f'icons: {len(names)} icons, {len(cfg["emoji"])} emoji · {a // 1024} KB light, {b // 1024} KB dark')


if __name__ == '__main__':
    main()
