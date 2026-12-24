"""Prepares the Carlton ad: removes baked-in text from the photo (OpenCV inpainting),
and crops the logo and icons that stay as pictures. Output goes to this folder."""
import cv2
import numpy as np

SRC = "src.jpg"
im = cv2.imread(SRC)
H, W = im.shape[:2]
b, g, r = [im[..., i].astype(int) for i in range(3)]
white = (r > 185) & (g > 185) & (b > 185)
gold = (r > 170) & (g > 120) & (b < 150) & (r - b > 90)

mask = np.zeros((H, W), np.uint8)


def add(region, pixels):
    x0, y0, x1, y1 = region
    sub = np.zeros((H, W), bool)
    sub[y0:y1, x0:x1] = pixels[y0:y1, x0:x1]
    mask[sub] = 255


add((115, 160, 905, 218), white)     # "OWN YOUR TERRITORY AS A"
add((115, 220, 965, 300), gold)      # "LUXURY FURNITURE"
add((85, 418, 915, 502), white)      # sub-headline
add((165, 1012, 1055, 1072), white | gold)  # "Explore Carlton's ..."

# Text stands out from its local background: add pixels that differ strongly
# from a blurred copy of the image, but only inside the text regions.
bg = cv2.medianBlur(im, 41)
diff = np.max(np.abs(im.astype(int) - bg.astype(int)), axis=2) > 28
text_zone = np.zeros((H, W), bool)
for (x0, y0, x1, y1) in [(115, 160, 905, 218), (115, 220, 965, 300),
                         (85, 418, 915, 502), (165, 1012, 1055, 1072)]:
    text_zone[y0:y1, x0:x1] = True
mask[diff & text_zone] = 255
mask = cv2.dilate(mask, np.ones((7, 7), np.uint8))
clean = cv2.inpaint(im, mask, 7, cv2.INPAINT_TELEA)
cv2.imwrite("background_clean.jpg", clean, [cv2.IMWRITE_JPEG_QUALITY, 93])

src = cv2.imread(SRC)
cv2.imwrite("logo_carlton.png", src[32:122, 52:385])
cv2.imwrite("icon_map.png", src[850:955, 96:212])
cv2.imwrite("icon_coins.png", src[850:950, 640:745])
cv2.imwrite("icon_arrow.png", src[1135:1192, 985:1050])
print("done; text pixels masked:", int((mask > 0).sum()))
