import sys
sys.path.insert(0,'pdf_lib')
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics as fm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor as col
for k,v in zip('rbh',['arial','arialbd','seguibl']):
 fm.registerFont(TTFont(k,'C:/Windows/Fonts/'+v+'.ttf'))
c=Canvas('../Govintham-Canva.pdf',pagesize=(810,810))
c.setTitle('Govintham | Franchise opportunity')
c.scale(.75,.75)
cream='#fff2df'
def box(x,y,w,h,color,r=0,a=0):
 c.saveState();c.translate(x+w/2,1080-y-h/2);c.rotate(a);c.setFillColor(col(color));c.roundRect(-w/2,-h/2,w,h,r,fill=1,stroke=0);c.restoreState()
def t(s,x,y,size,font='r',color='#080604',angle=0,width=None):
 c.saveState();c.translate(x,1080-y);c.rotate(angle);c.setFillColor(col(color));c.setFont(font,size)
 if width:c.scale(width/fm.stringWidth(s,font,size),1)
 c.drawCentredString(0,-size*.345,s);c.restoreState()
c.saveState()
p=c.beginPath();p.rect(0,131,1080,949)
def hole(x,y,w,h,a=0):
 import math
 m=math.radians(a)
 for i,(dx,dy) in enumerate([(-w/2,-h/2),(w/2,-h/2),(w/2,h/2),(-w/2,h/2)]):
  (p.lineTo if i else p.moveTo)(x+dx*math.cos(m)-dy*math.sin(m),1080-y+dy*math.cos(m)+dx*math.sin(m))
 p.close()
hole(584,207,604,157,3.95)
hole(499,322,121,32,3.95);hole(672,311,120,31,3.95)
hole(96,870,121,87);hole(936,849,213,17);hole(936,896,212,42)
c.clipPath(p,stroke=0,fillMode=0);c.drawImage('src.jpg',0,0,1080,1080);c.restoreState()
box(281,127,606,160,cream,0,3.95)
def title(s,x,y,z,f,w):t(s,x,y,z,f,'#070405',3.95,w)
title('OWN A PURE-VEG',586,140,35,'b',318)
title('SOUTH INDIAN CAFE.',586,183,43,'h',443)
title('LET THE COMPANY RUN IT.',586,226,43,'h',582)
title("Your Capital. Govintham’s Operational Expertise.",572,268,21,'r',486)
box(328,281,489,1,'#18120d',0,3.95)
for x,y,s,d in [(499,322,'Complete Staffing','& Marketing Support'),(672,311,'Company-Operated','Franchise Model')]:
 box(x-61,y-16.5,122,33,cream,0,3.95)
 title(s,x,y-6,12,'r',99 if x==499 else 111);title(d,x,y+6,12,'r',112 if x==499 else 92)
box(30,817,132,104,'#100e0b',12)
for y,s,z,f,w in [(840,'COMPANY',21,'b',110),(863,'OPERATED',21,'b',113),(883,'Franchise',19,'r',88),(902,'Model',19,'r',57)]:t(s,96,y,z,f,cream,0,w)
box(825,839,222,20,'#282214',4)
t('NOW INVITING BUSINESS PARTNERS',936,849,11.6,'b','#ffffff',0,210)
box(820,865,232,63,cream,13)
t('ENQUIRE NOW',936,896,24,'h','#351f11',0,171)
c.saveState();p=c.beginPath();p.rect(0,41,1080,90);c.clipPath(p,stroke=0)
c.linearGradient(0,131,0,41,[col('#946e38'),col('#855f2c'),col('#62401f')],[0,.55,1]);c.restoreState()
box(514,974,2,39,'#d7ac63')
for s,x,y,w in [('Capital starts',132,984,130),('from',174,1004,45),('Monthly Minimum',660,982,173),('Payout Protection',661,1002,170)]:t(s,x,y,20,'r',cream,0,w)
t('₹90 Lakhs*',330,992,47,'h',cream,0,253)
t('₹1.80 Lakhs*',898,991,47,'h',cream,0,284)
box(0,1039,1080,41,'#100c07')
t('*Disclaimer: Commercial figures applicable to the Select franchise model. Payouts subject to applicable agreement terms and business risks. Returns are not guaranteed.',540,1057,13,'r',cream,0,1040)
c.save()
