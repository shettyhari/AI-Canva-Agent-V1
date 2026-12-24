"""Image helpers for importing a finished creative.

  python image_tools.py info <image>
      Prints {"width": W, "height": H}.
  python image_tools.py vision <image> <out.jpg>
      Writes a smaller RGB JPEG (longest side 1568 px) for the text AI to read.
  python image_tools.py clean <image> <boxes.json> <out.png>
      Removes the text inside each box from the picture (OpenCV inpainting) and
      writes a full-resolution PNG. boxes.json is a list of {"x","y","w","h"} in pixels.
"""
import json
import sys

import cv2
import numpy as np
from PIL import Image


def info(path):
    with Image.open(path) as im:
        return {"width": im.width, "height": im.height}


def vision(path, out):
    with Image.open(path) as im:
        im = im.convert("RGB")
        im.thumbnail((1568, 1568))
        im.save(out, "JPEG", quality=92)
    return {"width": im.width, "height": im.height}


def clean(path, boxes_file, out):
    img = cv2.imread(path, cv2.IMREAD_COLOR)
    if img is None:
        raise SystemExit("could not read the image")
    H, W = img.shape[:2]
    boxes = json.load(open(boxes_file, encoding="utf-8"))
    # Text stands out from its local background: compare each pixel with a blurred copy.
    blurred = cv2.medianBlur(img, 41)
    diff = np.max(np.abs(img.astype(int) - blurred.astype(int)), axis=2) > 28
    mask = np.zeros((H, W), np.uint8)
    for b in boxes:
        x0 = max(0, int(b["x"]) - 4)
        y0 = max(0, int(b["y"]) - 4)
        x1 = min(W, int(b["x"] + b["w"]) + 4)
        y1 = min(H, int(b["y"] + b["h"]) + 4)
        if x1 <= x0 or y1 <= y0:
            continue
        region = diff[y0:y1, x0:x1]
        m = (region.astype(np.uint8) * 255)
        # If the difference found almost nothing, remove the whole box rather than leave the text.
        if m.mean() < 2.0:
            m[:] = 255
        mask[y0:y1, x0:x1] = np.maximum(mask[y0:y1, x0:x1], m)
    mask = cv2.dilate(mask, np.ones((7, 7), np.uint8))
    clean_img = cv2.inpaint(img, mask, 7, cv2.INPAINT_TELEA)
    cv2.imwrite(out, clean_img)
    return {"width": W, "height": H, "boxes": len(boxes)}


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "info":
        print(json.dumps(info(sys.argv[2])))
    elif cmd == "vision":
        print(json.dumps(vision(sys.argv[2], sys.argv[3])))
    elif cmd == "clean":
        print(json.dumps(clean(sys.argv[2], sys.argv[3], sys.argv[4])))
    else:
        raise SystemExit("unknown command")
