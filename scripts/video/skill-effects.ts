import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { roleRelicCell, skillRelicCell, skillRelicPose, skillMotionFrame, skillEffectFrame, type SkillEffectKind, type SkillSpritePose } from '../../packages/protocol/src/skill-effects';
export { skillEffectForEvent, SKILL_EFFECT_DURATION_MS } from '../../packages/protocol/src/skill-effects';
export type { SkillEffect, SkillEffectKind } from '../../packages/protocol/src/skill-effects';

type Atlas = CanvasImageSource & { width: number; height: number };
export interface SkillAtlases { actions: Atlas; impacts: Atlas }
let loaded: Promise<{ roles: Atlas; skills: SkillAtlases }> | undefined;
export function loadTableRelics() {
  if (!loaded) {
    const require = createRequire(import.meta.url);
    const { loadImage } = require(process.env.VIDEO_CANVAS_MODULE || '@napi-rs/canvas');
    const dir = resolve('apps/web/public/art/moon-village');
    loaded = Promise.all(['role-relics-v1.webp', 'skill-actions-v2.webp', 'skill-impacts-v2.webp'].map(name => loadImage(resolve(dir, name)) as Promise<Atlas>))
      .then(([roles, actions, impacts]) => ({ roles, skills: { actions, impacts } }));
  }
  return loaded;
}

function paintCell(ctx: CanvasRenderingContext2D, atlas: Atlas, cell: number, columns: number, x: number, y: number, size: number) {
  const w = atlas.width / columns, h = atlas.height / 3;
  ctx.drawImage(atlas, cell % columns * w, Math.floor(cell / columns) * h, w, h, x, y, size, size);
}
export function drawRoleRelic(ctx: CanvasRenderingContext2D, atlas: Atlas, visibleRole: string, x: number, y: number, size: number) {
  paintCell(ctx, atlas, roleRelicCell(visibleRole), 4, x, y, size);
}

/** Canvas 的 Path2D 由调用方注入，兼容浏览器和 @napi-rs/canvas。 */
export function drawSkillEffect(g: CanvasRenderingContext2D, Path: typeof Path2D, kind: SkillEffectKind, elapsedMs: number, x: number, y: number, size: number, atlas?: Atlas | SkillAtlases): void {
  if (atlas && 'actions' in atlas) {
    const frame = skillMotionFrame(kind, elapsedMs);
    if (!frame.visible) return;
    const paintLayer = (image: Atlas, pose: SkillSpritePose) => {
      if (pose.opacity <= 0) return;
      g.save();
      g.translate(x + size * pose.x, y + size * pose.y);
      g.rotate(pose.rotation * Math.PI / 180);
      g.scale(pose.scaleX, pose.scaleY);
      g.globalAlpha *= pose.opacity;
      const side = size * pose.size;
      paintCell(g, image, skillRelicCell(kind), 3, -side / 2, -side / 2, side);
      g.restore();
    };
    paintLayer(atlas.actions, frame.action);
    paintLayer(atlas.impacts, frame.impact);
    return;
  }
  if (atlas) {
    const pose = skillRelicPose(kind, elapsedMs);
    if (!pose.visible) return;
    g.save();
    g.translate(x, y);
    g.scale(size, size);
    // Keep the artwork outside the central face and above the two pinned identity badges.
    g.beginPath();
    g.rect(0, 0, 1, .72);
    g.rect(.27, .31, .46, .41);
    g.clip('evenodd');
    g.translate(.5 + pose.dx, .35 + pose.dy);
    g.rotate(pose.rotation * Math.PI / 180);
    g.scale(pose.scale, pose.scale);
    paintCell(g, atlas, skillRelicCell(kind), 3, -.5, -.39, 1);
    g.restore();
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
