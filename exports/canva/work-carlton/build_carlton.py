"""Builds an editable PPTX (imports into Canva) for the Carlton stockist ad.

Canvas is 1217x1293 px, matching the source image. The photo is the background
with its baked-in text removed (prep_carlton.py). Every line of copy is a live
text box; the gold bar, the two feature cards and the CTA button are native
shapes that cover the originals, with their icons kept as cropped pictures.
"""
from pptx import Presentation
from pptx.util import Emu, Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR

HERE = "C:/Users/my pc/AI Canva Agent/exports/canva/work-carlton/"
OUT = "C:/Users/my pc/AI Canva Agent/exports/canva/carlton-stockist-ad-canva.pptx"

W, H = 1217, 1293
E = lambda v: Emu(int(round(v * 9525)))   # 1 px = 9525 EMU
PT = lambda px: Pt(px * 0.75)             # font px -> pt

WHITE = RGBColor(255, 255, 255)
GOLD = RGBColor(236, 186, 84)
GOLD_BAR = RGBColor(232, 180, 90)
GOLD_LINE = RGBColor(214, 170, 90)
INK = RGBColor(18, 14, 8)
CARD = RGBColor(30, 26, 19)
FONT = "Arial"

prs = Presentation()
prs.slide_width = E(W)
prs.slide_height = E(H)
slide = prs.slides.add_slide(prs.slide_layouts[6])


def shape(kind, x, y, w, h, fill=None, line=None, radius=None, name=None):
    s = slide.shapes.add_shape(kind, E(x), E(y), E(w), E(h))
    if fill is None:
        s.fill.background()
    else:
        s.fill.solid()
        s.fill.fore_color.rgb = fill
    if line is None:
        s.line.fill.background()
    else:
        s.line.color.rgb = line[0]
        s.line.width = Pt(line[1])
    if radius is not None:
        s.adjustments[0] = radius
    s.shadow.inherit = False
    if name:
        s.name = name
    return s


def text(x, y, w, h, paragraphs, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP,
         name=None, spacing=None):
    """paragraphs: list of lists of runs; a run is (text, px, color, bold, italic)."""
    tb = slide.shapes.add_textbox(E(x), E(y), E(w), E(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = anchor
    for i, runs in enumerate(paragraphs):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        if spacing:
            p.line_spacing = spacing
        for (s, size, color, bold, italic) in runs:
            r = p.add_run()
            r.text = s
            f = r.font
            f.name = FONT
            f.size = PT(size)
            f.bold = bold
            f.italic = italic
            f.color.rgb = color
    if name:
        tb.name = name
    return tb


# 1. Background photo, text already removed
bg = slide.shapes.add_picture(HERE + "background_clean.jpg", 0, 0, E(W), E(H))
bg.name = "Background photo"

# 2. Logo (cropped from the original)
slide.shapes.add_picture(HERE + "logo_carlton.png", E(52), E(32), E(333), E(90)).name = "Logo - Carlton"

# 3. Headline
text(125, 158, 820, 56, [[("OWN YOUR TERRITORY AS A", 50, WHITE, True, False)]],
     name="Headline line 1")
text(125, 212, 900, 90, [[("LUXURY FURNITURE", 74, GOLD, True, False)]],
     name="Headline line 2")

# Gold slanted bar with STOCKIST
bar = slide.shapes.build_freeform(E(150), E(307), scale=1.0)
bar.add_line_segments([(E(640), E(307)), (E(585), E(392)), (E(96), E(392))], close=True)
bar_shape = bar.convert_to_shape()
bar_shape.fill.solid()
bar_shape.fill.fore_color.rgb = GOLD_BAR
bar_shape.line.fill.background()
bar_shape.name = "Stockist bar"
text(96, 310, 544, 80, [[("STOCKIST", 66, INK, True, True)]],
     align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE, name="Headline line 3")

# 4. Sub-headline
text(93, 416, 830, 84, [
    [("Become Carlton\u2019s regional supply partner and lead", 30, WHITE, False, False)],
    [("premium furniture distribution across your territory.", 30, WHITE, False, False)],
], name="Sub-headline", spacing=1.05)

# 5. Feature cards (cover the baked cards, keep icons as pictures)
shape(MSO_SHAPE.ROUNDED_RECTANGLE, 65, 828, 463, 149, fill=CARD, line=(GOLD_LINE, 2.25),
      radius=0.12, name="Card 1")
shape(MSO_SHAPE.ROUNDED_RECTANGLE, 612, 828, 548, 149, fill=CARD, line=(GOLD_LINE, 2.25),
      radius=0.12, name="Card 2")
slide.shapes.add_picture(HERE + "icon_map.png", E(96), E(850), E(116), E(105)).name = "Icon - Map pin"
slide.shapes.add_picture(HERE + "icon_coins.png", E(640), E(850), E(105), E(100)).name = "Icon - Coins"
text(240, 856, 300, 46, [[("Exclusive", 34, WHITE, True, False)]], name="Card 1 title")
text(240, 900, 300, 40, [[("Territory Rights", 30, WHITE, False, False)]], name="Card 1 text")
text(768, 852, 380, 46, [[("5% Invoice Margin", 34, WHITE, True, False)]], name="Card 2 title")
text(768, 898, 380, 40, [[("on Every Eligible Invoice", 27, WHITE, False, False)]], name="Card 2 text")

# 6. Explore line
text(120, 1016, 977, 48, [[
    ("Explore ", 36, WHITE, False, False),
    ("Carlton\u2019s State Stockist Partnership.", 36, GOLD, True, False),
]], align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE, name="Explore line")

# 7. CTA button (gold pill) with arrow icon
btn = shape(MSO_SHAPE.ROUNDED_RECTANGLE, 125, 1108, 967, 110, fill=GOLD, radius=0.5,
            name="CTA button")
btn.fill.gradient()
btn.fill.gradient_angle = 90
btn.fill.gradient_stops[0].color.rgb = RGBColor(248, 208, 110)
btn.fill.gradient_stops[1].color.rgb = RGBColor(226, 172, 78)
text(180, 1130, 790, 66, [[("ENQUIRE FOR STOCKIST OPPORTUNITY", 36, INK, True, False)]],
     anchor=MSO_ANCHOR.MIDDLE, name="CTA text")
slide.shapes.add_picture(HERE + "icon_arrow.png", E(985), E(1135), E(57), E(57)).name = "Icon - Arrow"

prs.save(OUT)
print("saved", OUT)
