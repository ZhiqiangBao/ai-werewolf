import { createRequire } from 'node:module';
import type { SKRSContext2D } from '@napi-rs/canvas';

export const { Path2D: Path, createCanvas, loadImage } =
  createRequire(import.meta.url)(process.env.VIDEO_CANVAS_MODULE || '@napi-rs/canvas') as typeof import('@napi-rs/canvas');

export const clamp = (v: number) => Math.max(0,Math.min(1,v));
export const mix = (a: number,b: number,k: number) => a+(b-a)*k;
export function ease(x: number) {
  const t = clamp(x);
  return t*t*(3-2*t);
}

type Paint = string | ReturnType<SKRSContext2D['createLinearGradient']>;
export type Pen = ReturnType<typeof brush>;

export function brush(g: SKRSContext2D) {
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const stack = (x: number, y: number, r = 0, sx = 1, sy = sx) => {
    g.save(); g.translate(x,y);
    if (r) g.rotate(r);
    if (sx !== 1 || sy !== 1) g.scale(sx,sy);
  };
  const pop = () => g.restore();
  function grad(x: number,y: number,x1: number,y1: number,...colors: string[]) {
    const p = g.createLinearGradient(x,y,x1,y1);
    colors.forEach((color,i) => p.addColorStop(i/(colors.length-1),color));
    return p;
  }
  const path = (d: string, fill: Paint, stroke?: Paint, w = 1) => {
    const p = new Path(d);
    if (fill) { g.fillStyle = fill; g.fill(p); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = w; g.stroke(p); }
    return p;
  };
  const line = (d: string, color: Paint, w = 1) => path(d,'',color,w);
  function oval(x: number, y: number, rx: number, ry: number, fill: Paint, stroke?: Paint, width = 1, r = 0) {
    g.beginPath();
    g.ellipse(x,y,rx,ry,r,0,2*Math.PI);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke(); }
  }
  function glow(x: number,y: number,w: number,h: number,color: string) {
    stack(x,y,0,w,h);
    const p = g.createRadialGradient(0,0,0,0,0,1);
    p.addColorStop(0,color); p.addColorStop(1,color.slice(0,7)+'00');
    g.fillStyle = p; g.fillRect(-1,-1,2,2); pop();
  }
  return { g, stack, pop, grad, oval, line, path, glow };
}
