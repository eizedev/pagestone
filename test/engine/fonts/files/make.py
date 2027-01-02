"""Draws the fonts of the tests: families of boxes, so no licence of a real font applies.

Run it from the repository root after a change:

    uvx --from "fonttools[woff]==4.69.1" python test/engine/fonts/files/make.py

Each character is a box as wide as its advance width, and every one is wider than in Inter: what was
measured in Inter does not fit. They have the letters, digits and signs of German and English, but no
Polish letter and no check mark. The dates are fixed, so the files stay the same.
"""

from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.ttGlyphPen import TTGlyphPen

HERE = Path(__file__).parent
CHARACTERS = [*range(0x21, 0x7F), *map(ord, "ÄÖÜäöüß§–—…€·×−")]
UNITS = 1000


def box(pen, width, height):
    pen.moveTo((60, 0))
    pen.lineTo((60, height))
    pen.lineTo((width - 60, height))
    pen.lineTo((width - 60, 0))
    pen.closePath()


def draw(family, style, weight, file, *, width, cff=False, flavor=None, axes=None):
    names = {code: f"uni{code:04X}" for code in CHARACTERS}
    order = [".notdef", "space", *names.values()]
    widths = {".notdef": width, "space": width // 2, **dict.fromkeys(names.values(), width)}
    font = FontBuilder(UNITS, isTTF=not cff)
    font.setupGlyphOrder(order)
    font.setupCharacterMap({0x20: "space", 0xA0: "space", **names})
    glyphs = {}
    for name in order:
        pen = T2CharStringPen(width, None) if cff else TTGlyphPen(None)
        if name != "space":
            box(pen, width, 700 if name[3:] < "0061" else 500)
        glyphs[name] = pen.getCharString() if cff else pen.glyph()
    if cff:
        font.setupCFF(f"{family}-{style}".replace(" ", ""), {}, glyphs, {})
    else:
        font.setupGlyf(glyphs)
    font.setupHorizontalMetrics({name: (each, 60) for name, each in widths.items()})
    font.setupHorizontalHeader(ascent=900, descent=-200)
    font.setupNameTable({"familyName": family, "styleName": style, "psName": f"{family}-{style}".replace(" ", "")})
    font.setupOS2(usWeightClass=weight, sTypoAscender=900, sTypoDescender=-200, usWinAscent=900, usWinDescent=200)
    font.setupPost()
    if axes:
        font.setupFvar(axes, [])
    font.updateHead(created=0, modified=0)
    font.font.recalcTimestamp = False
    font.font.flavor = flavor
    font.save(HERE / file)


FORMATS = {"ttf": {}, "otf": {"cff": True}, "woff": {"flavor": "woff"}, "woff2": {"flavor": "woff2"}}
for kind, options in FORMATS.items():
    family = f"Boxes {kind.upper()}"
    draw(family, "Regular", 400, f"boxes-regular.{kind}", width=900, **options)
    draw(family, "Bold", 700, f"boxes-bold.{kind}", width=1000, **options)
draw("Boxes Variable", "Regular", 400, "boxes-variable.ttf", width=900, axes=[("wght", 100, 400, 900, "Weight")])
