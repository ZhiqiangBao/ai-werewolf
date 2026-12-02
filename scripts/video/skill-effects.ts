import { paintEmblem } from './paint-emblem';
import { ROLE_RELIC_GLYPHS } from '../../packages/protocol/src/role-relics';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { roleRelicCell, skillRelicCell, skillMotionFrame, skillEffectFrame, type SkillEffectKind, type SkillSpritePose } from '../../packages/protocol/src/skill-effects';
export { skillEffectForEvent, SKILL_EFFECT_DURATION_MS, LEGACY_SKILL_EFFECT_DURATION_MS } from '../../packages/protocol/src/skill-effects';
export type { SkillEffect, SkillEffectKind } from '../../packages/protocol/src/skill-effects';

type Atlas = CanvasImageSource & { width: number; height: number };
export interface SkillAtlases { actions: Atlas; impacts: Atlas; guardCels: Atlas }
export interface GuardPlacement { offsetX: number; offsetY: number; scale: number }
let loaded: Promise<{ roles: Atlas; skills: SkillAtlases }> | undefined;
export function loadTableRelics() {
  if (!loaded) {
    const require = createRequire(import.meta.url);
    const { loadImage } = require(process.env.VIDEO_CANVAS_MODULE || '@napi-rs/canvas');
    const dir = resolve('apps/web/public/art/moon-village');
    loaded = Promise.all(['role-tokens-v2.webp', 'skill-actions-v2.webp', 'skill-impacts-v2.webp', 'guard-impact-cels-v3.webp'].map(name => loadImage(resolve(dir, name)) as Promise<Atlas>))
      .then(([roles, actions, impacts, guardCels]) => ({ roles, skills: { actions, impacts, guardCels } }));
  }
  return loaded;
}

function paintCell(ctx: CanvasRenderingContext2D, atlas: Atlas, cell: number, columns: number, x: number, y: number, size: number, rows = 3) {
  const w = atlas.width / columns, h = atlas.height / rows;
  ctx.drawImage(atlas, cell % columns * w, Math.floor(cell / columns) * h, w, h, x, y, size, size);
}
export function drawRoleRelic(ctx: CanvasRenderingContext2D, atlas: Atlas, visibleRole: string, x: number, y: number, size: number) {
  const glyph = ROLE_RELIC_GLYPHS[visibleRole];
  if (glyph) paintEmblem(ctx, glyph.layers, x, y, size);
  else paintCell(ctx, atlas, roleRelicCell(visibleRole), 4, x, y, size);
}

/**
 * Canvas 的 Path2D 由调用方注入，兼容浏览器和 @napi-rs/canvas。
 * 守护的头像边缘默认只描上缘和两侧；整张人物卡都是头像的竖屏主体改为闭合描边。
 */
export function drawSkillEffect(g: CanvasRenderingContext2D, Path: typeof Path2D, kind: SkillEffectKind, elapsedMs: number, x: number, y: number, size: number, atlas?: SkillAtlases, closedEdge = false, guardPlacement?: GuardPlacement): void {
  if (atlas) {
    const frame = skillMotionFrame(kind, elapsedMs);
    if (!frame.visible) return;
    const paintLayer = (image: Atlas, pose: SkillSpritePose, cell = skillRelicCell(kind), rows = 3) => {
      if (pose.opacity <= 0) return;
      g.save();
      g.translate(x + size * pose.x, y + size * pose.y);
      g.rotate(pose.rotation * Math.PI / 180);
      g.scale(pose.scaleX, pose.scaleY);
      g.globalAlpha *= pose.opacity;
      const side = size * pose.size;
      paintCell(g, image, cell, 3, -side / 2, -side / 2, side, rows);
      g.restore();
    };
    if (kind === 'guard' && frame.guardCel !== undefined) {
      const pose = guardPlacement ? { ...frame.action, x: frame.action.x + guardPlacement.offsetX, y: frame.action.y + guardPlacement.offsetY, size: frame.action.size * guardPlacement.scale } : frame.action;
      paintLayer(atlas.guardCels, pose, frame.guardCel, 2);
      if (frame.guardEdgeOpacity) {
        g.save(); g.translate(x, y); g.scale(size / 100, size / 100);
        g.globalAlpha *= frame.guardEdgeOpacity; g.lineCap = 'round'; g.lineJoin = 'round';
        const edge = new Path(closedEdge ? 'M15 3 L85 3 Q97 3 97 15 L97 85 Q97 97 85 97 L15 97 Q3 97 3 85 L3 15 Q3 3 15 3 Z' : 'M3 67 L3 15 Q3 3 15 3 L85 3 Q97 3 97 15 L97 67');
        g.strokeStyle = '#27daf8'; g.lineWidth = 6; g.stroke(edge);
        g.strokeStyle = '#ffffff'; g.lineWidth = 2.5; g.stroke(edge); g.restore();
      }
    } else {
      paintLayer(atlas.actions, frame.action);
      paintLayer(atlas.impacts, frame.impact);
    }
    return;
  }
  if (kind === 'heal' || kind === 'gift' || kind === 'badge') return;
  g.save();
  g.translate(x, y);
  g.scale(size / 100, size / 100);
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const shape of skillEffectFrame(kind, elapsedMs)) {
    g.save();
    for (const match of shape.transform?.matchAll(/(translate|scale)\(([-.\d]+)(?:[ ,]+([-.\d]+))?\)/g) ?? []) {
      const a = Number(match[2]), b = match[3] === undefined ? undefined : Number(match[3]);
      if (match[1] === 'translate') g.translate(a, b ?? 0);
      else g.scale(a, b ?? a);
    }
    const p = new Path(shape.path);
    g.globalAlpha *= shape.opacity ?? 1;
    if (shape.fill) { g.fillStyle = shape.fill; g.fill(p); }
    if (shape.stroke) { g.strokeStyle = shape.stroke; g.lineWidth = shape.width ?? 1; g.stroke(p); }
    g.restore();
  }
  g.restore();
}
