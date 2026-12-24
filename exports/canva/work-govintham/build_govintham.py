"""Builds an editable PPTX (imports into Canva) for the Govintham franchise ad.

Layout is rebuilt on a 1080x1080 px canvas. The original photo stays as the
background; the baked-in text is covered with native shapes and re-created as
editable text boxes, so every line can be changed in Canva.
"""
from pptx import Presentation
from pptx.util import Emu, Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR

HERE = "C:/Users/my pc/AI Canva Agent/exports/canva/work-govintham/"
OUT = "C:/Users/my pc/AI Canva Agent/exports/canva/govintham-select-franchise-ad-canva.pptx"

PX = 1080
E = lambda v: Emu(int(round(v * 9525)))          # 1 px = 9525 EMU on this canvas
PT = lambda px: Pt(px * 0.75)                    # font px -> pt

CREAM = RGBColor(255, 242, 223)
INK = RGBColor(38, 30, 22)
BROWN = RGBColor(120, 86, 42)
BROWN_D = RGBColor(92, 64, 30)
GOLD = RGBColor(190, 150, 90)
WHITE = RGBColor(255, 255, 255)
DARK = RGBColor(22, 18, 10)
FONT = "Arial"

prs = Presentation()
prs.slide_width = E(PX)
prs.slide_height = E(PX)
slide = prs.slides.add_slide(prs.slide_layouts[6])


def rect(x, y, w, h, color=None, shape=MSO_SHAPE.RECTANGLE, line=None, name=None, radius=None):
    s = slide.shapes.add_shape(shape, E(x), E(y), E(w), E(h))
    if color is None:
        s.fill.background()
    else:
        s.fill.solid()
        s.fill.fore_color.rgb = color
    if line is None:
        s.line.fill.background()
    else:
        s.line.color.rgb = line[0]
        s.line.width = Pt(line[1])
    if radius is not None and shape == MSO_SHAPE.ROUNDED_RECTANGLE:
        s.adjustments[0] = radius
    if name:
        s.name = name
    s.shadow.inherit = False
    return s


def text(x, y, w, h, runs, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, name=None, line_spacing=None):
    """runs: list of paragraphs; each paragraph is (string, px_size, color, bold, italic)."""
    tb = slide.shapes.add_textbox(E(x), E(y), E(w), E(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = anchor
    for i, (s, size, color, bold, italic) in enumerate(runs):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        if line_spacing:
            p.line_spacing = line_spacing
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


# 1. Background photo (original image, untouched)
pic = slide.shapes.add_picture(HERE + "src.jpg", 0, 0, E(PX), E(PX))
pic.name = "Background photo"

# 2. Headline panel: cover the baked-in text with cream, then re-type it
rect(252, 78, 660, 330, CREAM, MSO_SHAPE.ROUNDED_RECTANGLE, name="Headline panel", radius=0.06)
text(262, 112, 640, 130, [
    ("OWN A PURE-VEG", 46, INK, True, False),
    ("SOUTH INDIAN CAFE.", 46, INK, True, False),
    ("LET THE COMPANY RUN IT.", 46, INK, True, False),
], align=PP_ALIGN.CENTER, name="Headline", line_spacing=0.95)
text(262, 266, 640, 30, [
    ("Your Capital. Govintham's Operational Expertise.", 21, INK, False, True),
], align=PP_ALIGN.CENTER, name="Sub-headline")

# Two feature pills
for x, label, name in [(402, "Complete Staffing\n& Marketing Support", "Pill - Staffing"),
                       (576, "Company-Operated\nFranchise Model", "Pill - Model")]:
    rect(x, 296, 162 if x == 402 else 160, 54, CREAM, MSO_SHAPE.ROUNDED_RECTANGLE,
         line=(BROWN, 1), name=name, radius=0.18)
    lines = [(t, 12, INK, False, False) for t in label.split("\n")]
    text(x + 30, 301, 130, 46, lines, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.MIDDLE,
         name=name + " text", line_spacing=0.95)

# 3. Brand logos (cropped from the original, placed as images)
slide.shapes.add_picture(HERE + "logo_franchise.png", E(40), E(25), E(235), E(65)).name = "Logo - Franchise World"
slide.shapes.add_picture(HERE + "logo_govintham.png", E(920), E(15), E(152), E(120)).name = "Logo - Govintham"

# 4. Company-operated badge (bottom-left)
rect(30, 818, 132, 102, DARK, MSO_SHAPE.ROUNDED_RECTANGLE, line=(GOLD, 1), name="Badge box", radius=0.1)
text(30, 826, 132, 90, [
    ("COMPANY", 13, WHITE, True, False),
    ("OPERATED", 13, WHITE, True, False),
    ("Franchise", 14, WHITE, False, False),
    ("Model", 14, WHITE, False, False),
], align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE, name="Badge text", line_spacing=0.95)

# 5. Enquiry block (right)
text(826, 840, 226, 18, [("NOW INVITING BUSINESS PARTNERS", 11, WHITE, False, False)],
     align=PP_ALIGN.CENTER, name="Inviting partners")
rect(820, 862, 232, 62, CREAM, MSO_SHAPE.ROUNDED_RECTANGLE, name="CTA button", radius=0.12)
text(820, 862, 232, 62, [("ENQUIRE NOW", 22, BROWN_D, True, False)],
     align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE, name="CTA text")

# 6. Bottom price bar (cover baked-in text with a brown gradient bar)
bar = rect(0, 946, PX, 96, BROWN, name="Price bar")
bar.fill.gradient()
bar.fill.gradient_angle = 0
stops = bar.fill.gradient_stops
stops[0].color.rgb = RGBColor(131, 95, 45)
stops[0].position = 0.0
stops[1].color.rgb = RGBColor(144, 107, 52)
stops[1].position = 1.0
rect(512, 972, 2, 46, GOLD, name="Divider")
text(60, 958, 440, 78, [
    ("Capital starts from", 20, WHITE, False, False),
    ("₹90 Lakhs*", 38, WHITE, True, False),
], align=PP_ALIGN.RIGHT, anchor=MSO_ANCHOR.MIDDLE, name="Capital block", line_spacing=0.9)
text(572, 968, 240, 54, [
    ("Monthly Minimum", 18, WHITE, False, False),
    ("Payout Protection", 18, WHITE, False, False),
], align=PP_ALIGN.RIGHT, anchor=MSO_ANCHOR.MIDDLE, name="Payout label", line_spacing=0.9)
text(822, 968, 230, 54, [
    ("₹1.80 Lakhs*", 36, WHITE, True, False),
], align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.MIDDLE, name="Payout value")

# 7. Disclaimer strip
rect(0, 1042, PX, 38, DARK, name="Disclaimer strip")
text(20, 1046, 1040, 30, [
    ("*Disclaimer: Commercial figures applicable to the Select franchise model. Payouts subject to applicable "
     "agreement terms and business risks. Returns are not guaranteed.", 11, WHITE, False, False),
], align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE, name="Disclaimer")

prs.save(OUT)
print("saved", OUT)
