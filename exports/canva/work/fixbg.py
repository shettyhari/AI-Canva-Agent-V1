# DAEWOO v2: redo the globe-edge area with a tight text mask (first pass smeared the globe outline)
import cv2, numpy as np
im=cv2.imread('work5/original.png'); old=cv2.imread('work5/bg_clean.png')
f=im.astype(int); b,g,r=f[...,0],f[...,1],f[...,2]
m=np.zeros(im.shape[:2],np.uint8)
def add(x0,y0,x1,y1,cond): m[y0:y1,x0:x1]|=(cond[y0:y1,x0:x1]).astype(np.uint8)*255
add(380,196,676,258,(g>140)&(b>170)&(r<170))
add(380,345,484,426,(r>105))
m=cv2.dilate(m,np.ones((7,7),np.uint8))
new=cv2.inpaint(im,m,5,cv2.INPAINT_TELEA)
w=np.zeros(im.shape[:2],np.float32); w[192:560,420:760]=1
w=cv2.GaussianBlur(w,(0,0),6)[...,None]; w[:, 860:]=0
out=(new*w+old*(1-w)).astype(np.uint8)
cv2.imwrite('canva/work/bg_daewoo_v2.png',out)
cv2.imwrite('canva/work/bgcmp.png',np.vstack([old[120:480,300:800],out[120:480,300:800],im[120:480,300:800]]))
