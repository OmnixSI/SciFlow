// Package the same transparent pigeon that is used in the window, title bar and tray.
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const src=new URL('../web/public/sciflow-pigeon.png',import.meta.url);
const out=new URL('../build/',import.meta.url);
const pigeon=await loadImage(fileURLToPath(src));
if (pigeon.width!==pigeon.height || pigeon.width<1024) throw new Error('A square, high resolution source is required');
mkdirSync(out,{recursive:true});
const icons=new Map();
function scale(size) {
  if (icons.has(size)) return icons.get(size);
  const canvas=createCanvas(size,size);
  const ctx=canvas.getContext('2d');
  ctx.imageSmoothingEnabled=true;
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(size<256 ? scale(size*2) : pigeon,0,0,size,size);
  icons.set(size,canvas);
  return canvas;
}

// Small Windows icons are 32-bit bottom-up DIBs with an AND mask so NSIS
// and legacy shell views can draw transparent edges. Use PNG for 256px.
function dib(size) {
  const rgba=scale(size).getContext('2d').getImageData(0,0,size,size).data;
  const stride=Math.ceil(size/32)*4;
  const pixels=size*size*4;
  const b=Buffer.alloc(40+pixels+stride*size);
  b.writeUInt32LE(40); b.writeUInt32LE(size,4); b.writeUInt32LE(size*2,8);
  b.writeUInt16LE(1,12); b.writeUInt16LE(32,14); b.writeUInt32LE(pixels,20);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const src=((size-y-1)*size+x)*4,dst=40+(y*size+x)*4;
    b[dst]=rgba[src+2]; b[dst+1]=rgba[src+1]; b[dst+2]=rgba[src]; b[dst+3]=rgba[src+3];
    if (!rgba[src+3]) b[40+pixels+y*stride+(x>>3)]|=0x80>>(x&7);
  }
  return b;
}
const sizes=[16,20,24,32,40,48,64,96,128,256];
const header=Buffer.alloc(6+16*sizes.length);
header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4);
let offset=header.length;
const frames=sizes.map((size,i)=>{
  const buf=size===256?scale(size).toBuffer('image/png'):dib(size);
  const pos=6+16*i;
  header[pos]=header[pos+1]=size&255;
  header.writeUInt16LE(1,pos+4);header.writeUInt16LE(32,pos+6);
  header.writeUInt32LE(buf.length,pos+8);header.writeUInt32LE(offset,pos+12);
  offset+=buf.length;
  return buf;
});
writeFileSync(new URL('pigeon.ico',out),Buffer.concat([header,...frames]));

function chunk(type,contents) {
  const prefix=Buffer.alloc(8);
  prefix.write(type,0,4,'ascii');prefix.writeUInt32BE(contents.length+8,4);
  return Buffer.concat([prefix,contents]);
}
const types={icp4:16,icp5:32,icp6:64,ic07:128,ic08:256,ic09:512,ic10:1024,ic11:32,ic12:64,ic13:256,ic14:512};
const pictures=Object.entries(types).map(([key,size])=>chunk(key,scale(size).toBuffer('image/png')));
writeFileSync(new URL('pigeon.icns',out),chunk('icns',Buffer.concat(pictures)));
console.log('SciFlow · '+sizes.length+' Windows frames, '+pictures.length+' macOS frames');
