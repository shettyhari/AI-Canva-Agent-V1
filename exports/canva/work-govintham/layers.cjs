const fs=require('fs'),ag=require('ag-psd'),sharp=require('sharp'),texts=require('./layers.json')
let W=1080,n=W*W,base=fs.readFileSync('base.ppm').subarray(-3*n),data=new Uint8ClampedArray(n*4),children=[]
function add(name,left,top,width,height,pixels,text){
 const pixelsOut=new Uint8ClampedArray(width*height*4)
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
 let i=(y+top)*W+x+left,j=(y*width+x)*4
 let [r,g,b,a]=pixels(i)
 pixelsOut.set([r,g,b,a],j)
 for(let [k,v] of [r,g,b].entries())data[i*4+k]=(v*a+data[i*4+k]*(255-a))/255
 data[i*4+3]=255
 }
 children.push({name,left,top,imageData:{width,height,data:pixelsOut},text})
}
let photo=i=>[base[i*3],base[i*3+1],base[i*3+2],255]
let blocks=[['Franchise World',40,30,230,50],['Govintham',924,15,147,120],['Enquiry button',820,865,232,63],['Operating model badge',29,816,134,107]]
add('Cafe and headline panel',0,0,W,949,i=>blocks.some(([,x,y,w,h])=>i%W>=x&&i%W<x+w&&i/W>=y&&i/W<y+h)?[0,0,0,0]:photo(i))
for(let b of blocks)add(...b,photo)
add('Price banner',0,949,W,90,photo)
add('Disclaimer strip',0,1039,W,41,photo)
for(let [j,t] of texts.entries()){
 let m=fs.readFileSync('mask-'+String(j+1).padStart(2,'0')+'.pgm').subarray(-n)
 let l=W,r=0,u=W,b=0
 for(let i=0;i<n;i++)if(m[i]<255){let x=i%W,y=Math.floor(i/W);l=Math.min(x,l);r=Math.max(x,r);u=Math.min(u,y);b=Math.max(b,y)}
 let rgb=Object.values(t.style.fillColor)
 add(t.text,l,u,r-l+1,b-u+1,i=>[...rgb,255-m[i]],t)
}
let buf=ag.writePsdBuffer({width:W,height:W,imageData:{width:W,height:W,data},children})
fs.writeFileSync('../Govintham-Editable.psd',buf)
ag.initializeCanvas(()=>{},(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}));let doc=ag.readPsd(buf,{useImageData:true})
console.log(doc.children.length,doc.children.filter(x=>x.text).length)
sharp(Buffer.from(doc.imageData.data),{raw:{width:W,height:W,channels:4}}).resize(600).png().toFile('proof.png')

