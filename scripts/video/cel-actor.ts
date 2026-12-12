import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { type Pen, ease, mix } from './cel-draw';
import type { Scene } from './stage';

export type Point = [number,number];
type Segment = [number,number,number,number];
type Eye = [number,number,number,number,number,string];
export type Face = {
  seat: number;
  lips?: Segment;
  eyes: Eye[];
  profile?: number;
  close?: boolean;
  closedArt?: string;
  hue?: string;
};
// One drawing replaces the entire silhouette at each exposure, on the edit's 30 fps clock.
export type Exposure = { at: number; art: string; cell: number; lips?: Segment };
export type Strip = { columns: number; rows: number; keys: Exposure[]; seat?: number; matte?: 'navy' };
export function drawingAt(strip: Strip, frame: number) {
  return strip.keys[Math.max(0,strip.keys.findLastIndex(key=>key.at<=frame))];
}

export type Key = [number,number,number,number];
export type Layer = {
  art: string;
  strip?: Strip;
  children?: Layer[];
  mask?: string;
  feather?: [number,number,number];
  effect?: 'stream' | 'reflection' | 'dust';
  pivot?: Point;
  motion?: Key[];
  drift?: number;
  face?: Face;
  at?: [number,number,number];
  flare?: [number,number,number,string];
};
export type Tableau = {
  backdrop: string; layers: Layer[];
  focus: Record<string,Point>;
  contact?: Point;
};
export type Album = {
  images: Record<string,string>;
  portraits: Record<string,Tableau>;
  actions: Record<string,Tableau>;
};

const finite = (p: number[], length: number) => Array.isArray(p) && p.length===length && p.every(Number.isFinite);
export async function readAlbum(path:string) {
  const album: Album=JSON.parse(await readFile(path,'utf8'));
  assert(album.images && album.portraits && album.actions,'Expected images, portraits and actions');
  for (const [key,file] of Object.entries(album.images)) {
    assert(typeof file==='string' && file.trim(),'Missing artwork file');
    album.images[key]=resolve(dirname(path),file);
  }
  const known=(key:string) => Object.hasOwn(album.images,key);
  for (const board of [...Object.values(album.portraits),...Object.values(album.actions)]) {
    assert(known(board.backdrop) && board.layers.length && Object.values(board.focus).length, 'Incomplete tableau');
    for (const xy of Object.values(board.focus)) assert(finite(xy,2),'Invalid focal point');
    if (board.contact) assert(finite(board.contact,2),'Invalid point of contact');
    const layers=board.layers.slice();
    for (const l of layers) {
      if (l.strip) {
        const {columns,rows,keys,matte}=l.strip;
        assert([columns,rows].every(x=>Number.isSafeInteger(x) && x>0) &&
          (!matte || matte==='navy') && keys[0]?.at===0,'Invalid animation sheet');
        for (const [i,k] of keys.entries()) {
          assert(known(k.art) && Number.isSafeInteger(k.cell) && k.cell>=0 && k.cell<columns*rows,
            'Missing animation cell');
          assert(Number.isSafeInteger(k.at) && (!i || k.at>keys[i-1].at),'Invalid exposure order');
          if(k.lips) assert(finite(k.lips,4),'Invalid mouth coordinates');
        }
      }
      if (l.children) layers.push(...l.children);
      assert(known(l.art),'Unknown layer');
      if (l.pivot) assert(finite(l.pivot,2),'Invalid pivot');
      if(l.feather) assert(finite(l.feather,3) && l.feather[2]>0 && l.feather[1]-l.feather[0]>2*l.feather[2],'Invalid feather');
      if (l.at) assert(finite(l.at,3) && l.at[2]!==0,'Invalid placement');
      if (l.motion) assert(l.motion.length && l.motion.every((k,i,a) => finite(k,4) &&
        k[0]>=0 && k[0]<=1 && (!i || a[i-1][0]<k[0])),'Keys must be ordered on a normalized clock');
      if (l.face) {
        if(l.face.closedArt) assert(known(l.face.closedArt),'Unknown blink art');
        if (l.face.lips) assert(finite(l.face.lips,4),'Invalid mouth coordinates');
        for (const eye of l.face.eyes) assert(finite(eye.slice(0,5) as number[],5) && typeof eye[5]==='string','Invalid eyelid');
      }
    }
  }
  return album;
}

const { sin, cos, atan2, hypot } = Math;

// Positions are offsets in the original art, plus a clockwise angle in degrees.
// Each joint is keyed on the same normalized action clock.
export function position(keys: Key[], u: number) {
  if (u<=keys[0][0]) return keys[0].slice(1);
  const i=keys.findLastIndex(k=>k[0]<=u);
  const a=keys[i], b=keys[i+1];
  if (!b) return a.slice(1);
  const q=(u-a[0])/(b[0]-a[0]), w=.31*q+.69*ease(q);
  return [mix(a[1],b[1],w),mix(a[2],b[2],w),mix(a[3],b[3],w)];
}

function speech(p:Pen,face:Face,amplitude:number,round:number) {
  if (!face.lips || amplitude<.032) return;
  const { path, stack, pop, grad, line, glow, oval, g }=p;
  const [x,y,a,b]=face.lips;
  const unit=hypot(a-x,b-y)/100;
  stack((a+x)/2,(b+y)/2,atan2(b-y,a-x),unit,unit);
  const q=amplitude, r=round*amplitude, l=-46+15*r, w=45-18*r;
  const top=-8*q-2*r;
  const bottom=24*q+6*r;
  const gap=`M${l} 0 Q-20 ${top-2} 0 ${top+.65} Q17 ${top-1} ${w} 0
    C${w-6} ${bottom*.66} 15 ${bottom} 1 ${bottom} Q-29 ${bottom} ${l} 0Z`;
  const shade=face.hue??'#9f4542';
  glow(0,6+bottom,37,8,shade+'6a');
  path(`M${l} 1 Q-12 ${bottom*2.28+16} ${w} 2 Q0 ${bottom*1.23} ${l} 1`,
    grad(0,0,0,bottom+11,shade,shade+'dc','#f9a9875c'));
  const hole=path(gap,grad(0,top,0,bottom,'#1d0a0c','#481920','#792834'),'#57202ae3',1.25);
  g.save();g.clip(hole);
  if(q>.21) {
    oval(1,bottom+3,29,q*12,grad(0,bottom-8,0,bottom+4,'#c46461','#743538'));
    path(`M${l-3} -12L${w} -15L${w} 0 Q1 ${q*8+top*.47+2} ${l} 0Z`,grad(0,top,0,2,'#975449','#fff1d9'));
    line(`M${l} -1 Q0 ${top} ${w} 0`,'#572328a2',2);
  }
  g.restore();
  line(`M-13 ${bottom+4}q7 2 14 1`,'#ffddcbb0',1.88);
  pop();
}

// Draw eyelids over the original iris. Keep the brow line and the underlying painted face.
type Sprite=Parameters<Pen['g']['drawImage']>[0];
function lid(p:Pen,eye:Eye,blink:number,gaze:number,closed?: Sprite) {
  const [x,y,a,b,h,skin]=eye;
  const { stack, pop, line, path, oval, grad, glow }=p;
  const width=hypot(a-x,b-y);
  stack((a+x)/2,(b+y)/2,atan2(b-y,a-x));
  const l=-width*.59,r=-l;
  if (closed && blink>.024) {
    const {g}=p;
    g.save();
    const d=width*.73;
    g.beginPath();
    g.ellipse(0,0,d,h*1.86,0,0,2*Math.PI);
    g.clip();
    g.rotate(-atan2(b-y,a-x));
    g.globalAlpha*=ease((blink-.02)*1.37);
    g.drawImage(closed,-(a+x)/2,-(b+y)/2);
    g.restore();
  } else if(blink>.024){
    const q=blink, bottom=h*(q*1.54-.856);
    const d=`M${l} 0 Q${-r*.3} ${bottom*1.94} ${r} 0`;
    path(d+`Q${r*.36} ${-h*1.92} 0 ${-h*1.19} Q${-r} ${-h*.94} ${l} 0Z`,grad(0,-h*1.42,0,bottom+.5,
      skin+'00',skin,skin,'#a4675d'));
    const shade=grad(l,0,r,0,'#29131b10','#2f1618','#150b11','#29131644');
    path(d+`Q0 ${bottom*2+4.2} ${l} 0Z`,shade);
    line(d,shade,1.56);
    line(`M${l*.88} -3 Q-2 ${bottom*1.86-7} ${r*.67} -4`,'#57291c79',.73);
    if(q>.37) for(let j=0;j<6;j++){
      const px=l*.84+j*width*.056, py=bottom*(1-(px/l)**2);
      line(`M${px} ${py} l-3 ${1.4+j*.35}`,'#211016b5',.8);
    }
  } else {
    glow(width*(gaze-.17),-.19*h,3.2,2.3,'#ffdaaa91');
    oval(width*(gaze-.17),-.19*h,.98,.74,'#ffe8c8be');
  }
  pop();
}

export function expression(p:Pen, face:Face, s:Scene, frame:number,closed?: Sprite) {
  const local=frame-s.start, t=frame/30, n=face.seat;
  const u=local/s.frames;
  const v=1-ease(Math.abs((t+n*.619)%(3.03+n*.066)-.154)/.147);
  const close=face.close || s.kind==='dawn' || (s.night && s.target===n && n!==s.seat);
  const blink=close ? (s.kind==='dawn'?ease(u*3):1) : s.kind==='phase' && s.night ? Math.max(v,ease((u-.19)*2.81)) : v;
  for (const eye of face.eyes) lid(p,eye,blink,.14+.042*sin(2.46*t+n),closed);
  if (s.seat===n) speech(p,face,s.voice[local]??0,s.round?.[local]??0);
}

export function breathing(face:Face,s:Scene,frame:number) {
  const n=face.seat, t=frame/30, k=frame-s.start;
  const active=n===s.seat;
  const nod=active ? .64*sin(k*.163)+.33*cos(k*.276)+(s.voice[k]??0)*.42 : .36*sin(t*2.84+n);
  const down=s.kind==='phase' && s.night || s.kind==='dawn'?ease(k/s.frames*2.83):0;
  const turn=sin(n*5+t*1.78);
  return [turn*2.3+nod*2.1,3.36*cos(t*2.47+n)+nod*2.61+down*12,
    (.015*turn+.024*nod+.104*down)*(face.profile??1)];
}
