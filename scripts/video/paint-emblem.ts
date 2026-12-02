import { createRequire } from 'node:module';
import { EMBLEM_SIZE, type EmblemLayer } from '../../packages/protocol/src/emblem';

const require = createRequire(import.meta.url);
const CanvasPath = require(process.env.VIDEO_CANVAS_MODULE || '@napi-rs/canvas').Path2D as typeof Path2D;
const paths = new Map<string, Path2D>();

export function paintEmblem(ctx: CanvasRenderingContext2D, layers: readonly EmblemLayer[], x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / EMBLEM_SIZE, size / EMBLEM_SIZE);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const layer of layers) {
    let path = paths.get(layer.path);
    if (!path) {
      path = new CanvasPath(layer.path);
      paths.set(layer.path, path);
    }
    if (layer.fill) {
      ctx.fillStyle = layer.fill;
      ctx.fill(path);
    }
    if (layer.stroke) {
      ctx.strokeStyle = layer.stroke;
      ctx.lineWidth = layer.width ?? 2;
      ctx.stroke(path);
    }
  }
  ctx.restore();
}
