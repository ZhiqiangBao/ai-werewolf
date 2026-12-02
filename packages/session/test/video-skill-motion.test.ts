import { createRequire } from 'node:module';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { skillMotionFrame, SKILL_EFFECT_DURATION_MS, type SkillEffectKind } from '../../protocol/src/skill-effects';
import { drawSkillEffect, loadTableRelics } from '../../../scripts/video/skill-effects';
import { portraitSkillLayer, writePortraitSkillFrames } from '../../../scripts/video/vertical-scene';
import { drawDeathMarks } from '../../../scripts/video/death-overlay';
import { replay } from '../../../scripts/video/replay';
import type { Script } from '../../../scripts/video/project';
import { effectFrameBounds } from '../../../scripts/video/video-effect';

const { createCanvas, loadImage, Path2D } = createRequire(import.meta.url)('@napi-rs/canvas');

const kinds: SkillEffectKind[] = ['guard', 'inspect', 'poison', 'shot', 'wolf', 'mimic', 'heal', 'gift', 'badge'];
it('draws only the death causes visible to the current audience after dawn', () => {
  const script = { perspective: 'god', cast: [{ seat: 1, role: 'villager' }], events: [
    { sourceSeq: 1, day: 1, phase: 'night', type: 'night.resolution', audience: 'god', text: '', data: { deaths: [{ seat: 1, causes: ['wolf', 'poison'] }] } },
    { sourceSeq: 2, day: 1, phase: 'day', type: 'dawn', audience: 'public', text: '', data: { deaths: [1] } },
  ] } as unknown as Script;
  expect(replay(script, 1).deaths.has(1)).toBe(false);
  const god = replay(script, 2).deaths.get(1)!, player = replay({ ...script, perspective: 'player', playerSeat: 1 }, 2).deaths.get(1)!;
  expect(god).toEqual(['wolf', 'poison']); expect(player).toEqual(['night']);
  const canvas = createCanvas(200, 200), g = canvas.getContext('2d'), blank = canvas.toBuffer('image/png');
  drawDeathMarks(g, [], 50, 50, 100); expect(canvas.toBuffer('image/png')).toEqual(blank);
  drawDeathMarks(g, player, 50, 50, 100); const playerMark = canvas.toBuffer('image/png');
  const alphaAt = (x: number, y: number) => g.getImageData(x, y, 1, 1).data[3];
  // Moon body at left, hollow at right and clear portrait corner.
  expect([alphaAt(84, 100), alphaAt(94, 108), alphaAt(112, 100), alphaAt(132, 65)]).toEqual([255, 255, 0, 0]);
  g.clearRect(0, 0, 200, 200); drawDeathMarks(g, god, 50, 50, 100); expect(canvas.toBuffer('image/png')).not.toEqual(playerMark);
  for (const [x, y, width, height] of [[0, 0, 50, 200], [150, 0, 50, 200], [50, 0, 100, 50], [50, 150, 100, 50]]) {
    expect(g.getImageData(x, y, width, height).data.some((value: number, i: number) => i % 4 === 3 && value > 0)).toBe(false);
  }
});
const box = (p: ReturnType<typeof skillMotionFrame>['action']) => {
  const angle = p.rotation * Math.PI / 180;
  const half = p.size * (Math.abs(Math.cos(angle)) * Math.abs(p.scaleX) + Math.abs(Math.sin(angle)) * Math.abs(p.scaleY)) / 2;
  const halfY = p.size * (Math.abs(Math.sin(angle)) * Math.abs(p.scaleX) + Math.abs(Math.cos(angle)) * Math.abs(p.scaleY)) / 2;
  return { left: p.x - half, right: p.x + half, top: p.y - halfY, bottom: p.y + halfY };
};

describe('shared short skill motion', () => {
  it('uses hand-drawn guard cels from the first frame through impact, deflection and withdrawal', () => {
    expect(SKILL_EFFECT_DURATION_MS).toBe(560);
    const frames = Array.from({ length: Math.ceil(SKILL_EFFECT_DURATION_MS * 30 / 1000) }, (_, i) => skillMotionFrame('guard', i * 1000 / 30));
    expect(frames.map(frame => frame.guardCel)).toEqual([0, 0, 1, 1, 2, 2, 2, 2, 3, 3, 3, 4, 4, 5, 5, 5, 5]);
    expect(frames.flatMap((frame, i) => frame.contactFlash ? [i] : [])).toEqual([2, 3]);
    expect(frames.slice(0, 2).every(frame => (frame.guardEdgeOpacity ?? 0) >= .9)).toBe(true);
    expect(frames[3].action.opacity).toBe(1);
    expect(frames[8].phase).toBe('recoil');
    expect(frames[14].guardEdgeOpacity).toBeGreaterThan(0);
    expect(frames[16].action.opacity).toBeLessThan(1);
    expect(skillMotionFrame('guard', SKILL_EFFECT_DURATION_MS).visible).toBe(false);
    // The same 100 ms frame is used when the viewer prefers reduced motion.
    expect(skillMotionFrame('guard', 100)).toMatchObject({ visible: true, guardCel: 1, contactFlash: true });
  });
  it('keeps portraits, identity badges and frame padding clear while the foreground remains substantial', () => {
    for (const kind of kinds.slice(1)) for (let frame = 0; frame < SKILL_EFFECT_DURATION_MS; frame += 5) {
      const motion = skillMotionFrame(kind, frame);
      for (const part of [motion.action, ...(motion.impact.opacity ? [motion.impact] : [])]) {
        const bounds = box(part);
        expect(bounds.left, `${kind} frame ${frame} left`).toBeGreaterThanOrEqual(-.70);
        expect(bounds.right, `${kind} frame ${frame} right`).toBeLessThanOrEqual(1.3);
        expect(bounds.top, `${kind} frame ${frame} top`).toBeGreaterThanOrEqual(-.18);
        expect(bounds.bottom, `${kind} frame ${frame} bottom`).toBeLessThanOrEqual(.72);
        expect(bounds.right <= .25 || bounds.left >= .75, `${kind} frame ${frame} face`).toBe(true);
      }
    }
    const guard = skillMotionFrame('guard', 100).action;
    expect(guard.size * 146).toBeGreaterThan(160);
    expect(box(guard).left).toBeGreaterThan(.35);
    expect(skillMotionFrame('guard', 200).action.rotation).toBeGreaterThan(Math.max(skillMotionFrame('guard', 0).action.rotation, skillMotionFrame('guard', 450).action.rotation));
    expect(new Set(kinds.slice(1).map((kind) => JSON.stringify(skillMotionFrame(kind, 80).action))).size).toBe(8);
    expect(kinds.slice(1).every(kind => skillMotionFrame(kind, 0).action.opacity > 0)).toBe(true);
  });
  it('uses the 3 by 2 guard cel and draws the same high contrast portrait edge in canvas', () => {
    const actions = { width: 300, height: 300 }, impacts = { width: 300, height: 300 }, guardCels = { width: 900, height: 600 };
    const g = { save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(), drawImage: vi.fn(), stroke: vi.fn(), globalAlpha: 1 };
    class FakePath { constructor(readonly path: string) {} }
    drawSkillEffect(g as unknown as CanvasRenderingContext2D, FakePath as unknown as typeof Path2D, 'guard', 100, 10, 20, 146, { actions, impacts, guardCels } as never);
    const motion = skillMotionFrame('guard', 100);
    expect(g.drawImage).toHaveBeenCalledTimes(1);
    expect(g.drawImage.mock.calls[0].slice(0, 5)).toEqual([guardCels, 300, 0, 300, 300]);
    expect(g.translate.mock.calls[0]).toEqual([10 + 146 * motion.action.x, 20 + 146 * motion.action.y]);
    expect(g.stroke).toHaveBeenCalledTimes(2);
    expect((g.stroke.mock.calls[0][0] as FakePath).path).toContain('M3 67');
  });
  it('writes one portrait overlay frame per clip frame and keeps the whole shield inside the 9:16 frame', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'portrait-effect-'));
    try {
      await writePortraitSkillFrames(directory, 'guard', 40);
      const files = (await readdir(directory)).sort(), layer = portraitSkillLayer();
      expect(files).toHaveLength(40);
      const bounds = effectFrameBounds(350, true), atlas = (await loadTableRelics()).skills;
      const pulse = createCanvas(bounds.width, bounds.height), pulseContext = pulse.getContext('2d');
      drawSkillEffect(pulseContext, Path2D, 'guard', 0, bounds.left, bounds.top, 350, { ...atlas, guardCels: createCanvas(atlas.guardCels.width, atlas.guardCels.height) }, true);
      const reference = createCanvas(layer.width, layer.height), referenceContext = reference.getContext('2d');
      referenceContext.drawImage(pulse, 0, 0, layer.width, layer.height);
      const portrait = { x: 315 - layer.x, y: 490 - layer.y, width: 450, height: 450 };
      const pulsePixels = Buffer.from(referenceContext.getImageData(portrait.x, portrait.y, portrait.width, portrait.height).data);
      const hasAlpha = (context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) =>
        width > 0 && height > 0 && context.getImageData(x, y, width, height).data.some((value, i) => i % 4 === 3 && value > 0);
      const painted: boolean[] = [];
      for (const [index, file] of files.entries()) {
        const image = await loadImage(join(directory, file));
        const canvas = createCanvas(layer.width, layer.height), g = canvas.getContext('2d');
        g.drawImage(image, 0, 0, layer.width, layer.height);
        painted.push(hasAlpha(g, 0, 0, layer.width, layer.height));
        // Include the frame edges in the forbidden screen region, so clipping and touching both fail.
        const x1 = Math.max(0, 1 - layer.x), y1 = Math.max(0, 1 - layer.y);
        const x2 = Math.min(layer.width, 1079 - layer.x), y2 = Math.min(layer.height, 1920 - layer.y);
        expect(hasAlpha(g, 0, 0, layer.width, y1) || hasAlpha(g, 0, y2, layer.width, layer.height - y2) ||
          hasAlpha(g, 0, y1, x1, y2 - y1) || hasAlpha(g, x2, y1, layer.width - x2, y2 - y1), `frame ${index} outside screen or touching edge`).toBe(false);
        expect(hasAlpha(g, 0, 0, layer.width, 1) || hasAlpha(g, 0, layer.height - 1, layer.width, 1) ||
          hasAlpha(g, 0, 0, 1, layer.height) || hasAlpha(g, layer.width - 1, 0, 1, layer.height), `frame ${index} layer edge`).toBe(false);
        if (index < 17) {
          expect(hasAlpha(g, 270 - layer.x, 274 - layer.y, 341, 113), `frame ${index} action card`).toBe(false);
          if (index === 0) {
            const actual = Buffer.from(g.getImageData(portrait.x, portrait.y, portrait.width, portrait.height).data);
            expect(actual.equals(pulsePixels), 'first frame inside portrait').toBe(true);
            expect(g.getImageData(540 - layer.x, Math.round(490 + 450 * .97) - layer.y, 1, 1).data[3]).toBeGreaterThan(200);
          }
        }
      }
      // Animation frames first, then fully transparent frames so the still plate is not cut short.
      expect(painted.slice(0, 17).every(Boolean)).toBe(true);
      expect(painted.slice(17).some(Boolean)).toBe(false);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }, 30000);
});
