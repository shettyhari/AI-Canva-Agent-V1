import json,math
src=open('poster.py',encoding='utf-8-sig').read().replace('../Govintham-Canva.pdf','base.pdf')
exec(src[:src.index('def t(')])
layers=[]
def t(s,x,y,size,font='r',color='#080604',angle=0,width=None):
 a=math.radians(angle);u=math.cos(a);v=math.sin(a);d=size*.345
 k=width/fm.stringWidth(s,font,size)
 layers.append(dict(text=s,transform=[u*k,-v*k,v,u,x+d*v,y+d*u],style=dict(font=dict(name=dict(r='ArialMT',b='Arial-BoldMT',h='SegoeUIBlack')[font]),fontSize=size,fillColor=dict(zip('rgb',bytes.fromhex(color[1:])))),paragraphStyle=dict(justification='center'),antiAlias='sharp',useFractionalGlyphWidths=True))
 draws.append((s,x,y,size,font,'#000000',angle,width))
draws=[]
exec(src[src.index('c.saveState()\np=c.beginPath()'):])
exec(src[src.index('def t('):src.index('c.saveState()\np=c.beginPath()')])
c=Canvas('masks.pdf',pagesize=(810,810))
for args in draws:
 c.scale(.75,.75);t(*args);c.showPage()
c.save()
json.dump(layers,open('layers.json','w'))
