"""Exports a creative layer document to an editable PowerPoint file (one slide).

Usage: python export_pptx.py <job.json> <out.pptx>
Each layer becomes its own object: pictures for the background, shapes for panels and buttons,
and text boxes for copy, so the file opens in Canva (Create > Import file) with everything editable.
"""
import json
import sys

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Emu, Pt

PX = 9525  # EMU per pixel on this canvas


def E(v):
    return Emu(int(round(float(v) * PX)))


def rgb(hex_value):
    h = hex_value.lstrip("#")
    return RGBColor(int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


ALIGN = {"left": PP_ALIGN.LEFT, "center": PP_ALIGN.CENTER, "right": PP_ALIGN.RIGHT}
VALIGN = {"top": MSO_ANCHOR.TOP, "middle": MSO_ANCHOR.MIDDLE, "bottom": MSO_ANCHOR.BOTTOM}


def main():
    job = json.load(open(sys.argv[1], encoding="utf-8"))
    out = sys.argv[2]
    W, H = job["format"]["w"], job["format"]["h"]
    global PX
    # PowerPoint slides must be between 1 and 56 inches on each side. Small pictures are scaled up
    # and very large ones scaled down, keeping every object in the same place relative to the slide.
    lo = 914400 / max(1, min(W, H))
    hi = 51206400 / max(W, H)
    PX = min(hi, max(PX, lo))

    prs = Presentation()
    prs.slide_width = E(W)
    prs.slide_height = E(H)
    slide = prs.slides.add_slide(prs.slide_layouts[6])

    for L in job["layers"]:
        if L.get("hidden"):
            continue
        x, y, w, h = L.get("x", 0), L.get("y", 0), L.get("w", W), L.get("h", H)

        if L["type"] == "image":
            pic = slide.shapes.add_picture(L["src"], E(x), E(y), E(w), E(h))
            pic.name = L.get("name", "Background photo")

        elif L["type"] == "shape":
            kind = MSO_SHAPE.ROUNDED_RECTANGLE if L.get("radius") else MSO_SHAPE.RECTANGLE
            shape = slide.shapes.add_shape(kind, E(x), E(y), E(w), E(h))
            if L.get("radius"):
                shape.adjustments[0] = min(0.5, float(L["radius"]))
            shape.fill.solid()
            shape.fill.fore_color.rgb = rgb(L.get("fill", "#000000"))
            shape.line.fill.background()
            shape.shadow.inherit = False
            shape.name = L.get("name", "Shape")

        elif L["type"] == "text":
            box = slide.shapes.add_textbox(E(x), E(y), E(w), E(h))
            box.name = L.get("name", "Text")
            tf = box.text_frame
            tf.word_wrap = True
            tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
            tf.vertical_anchor = VALIGN.get(L.get("valign", "top"), MSO_ANCHOR.TOP)
            for i, line in enumerate(str(L.get("text", "")).split("\n")):
                p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
                p.alignment = ALIGN.get(L.get("align", "left"), PP_ALIGN.LEFT)
                run = p.add_run()
                run.text = line
                f = run.font
                f.name = L.get("font", "Arial")
                # canvas pixels to points: 1 px = 0.75 pt on a slide of this size
                f.size = Pt(float(L.get("size", 40)) * 0.75)
                f.bold = bool(L.get("bold"))
                f.italic = bool(L.get("italic"))
                f.color.rgb = rgb(L.get("color", "#000000"))

    prs.save(out)
    print(out)


if __name__ == "__main__":
    main()
