import { createRequire } from 'node:module';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { skillMotionFrame, SKILL_EFFECT_DURATION_MS, type SkillEffectKind } from '../../protocol/src/skill-effects';
import { drawSkillEffect } from '../../../scripts/video/skill-effects';
import { portraitSkillLayer, writePortraitSkillFrames } from '../../../scripts/video/vertical-scene';
import { effectFrameBounds } from '../../../scripts/video/video-effect';

const { createCanvas, loadImage } = createRequire(import.meta.url)('@napi-rs/canvas');

const kinds: SkillEffectKind[] = ['guard', 'inspect', 'poison', 'shot', 'wolf', 'mimic', 'heal', 'gift', 'badge'];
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
    expect(frames).toHaveLength(17);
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
    expect(skillMotionFrame('guard', 200).action.rotation).toBeGreaterThan(skillMotionFrame('guard', 0).action.rotation);
    expect(skillMotionFrame('guard', 450).action.rotation).toBeLessThan(skillMotionFrame('guard', 200).action.rotation);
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
      let left = Infinity, top = Infinity, right = -1, bottom = -1, edge = false, scale = 1;
      const painted: boolean[] = [];
      for (const file of files) {
        const image = await loadImage(join(directory, file)), canvas = createCanvas(image.width, image.height), g = canvas.getContext('2d');
        g.drawImage(image, 0, 0);
        const { data, width, height } = g.getImageData(0, 0, image.width, image.height);
        scale = layer.width / width;
        painted.push(false);
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          if (data[(y * width + x) * 4 + 3] < 8) continue;
          painted[painted.length - 1] = true;
          edge ||= x === 0 || y === 0 || x === width - 1 || y === height - 1;
          left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
        }
      }
      // Animation frames first, then fully transparent frames so the still plate is not cut short.
      expect(painted.slice(0, 17).every(Boolean)).toBe(true);
      expect(painted.slice(17).some(Boolean)).toBe(false);
      // The shield must not be clipped by its own canvas or by the 1080 by 1920 frame.
      expect(edge).toBe(false);
      expect(layer.x + left * scale).toBeGreaterThanOrEqual(0);
      expect(layer.x + right * scale).toBeLessThanOrEqual(1080);
      expect(layer.y + top * scale).toBeGreaterThanOrEqual(0);
      expect(layer.y + bottom * scale).toBeLessThanOrEqual(1920);
      // The focal portrait is a whole square card, so the pulse closes along its lower edge too.
      const first = await loadImage(join(directory, files[0])), probe = createCanvas(first.width, first.height).getContext('2d');
      probe.drawImage(first, 0, 0);
      const frame = effectFrameBounds(350, true);
      expect(probe.getImageData(frame.left + 175, Math.round(frame.top + 350 * .97), 1, 1).data[3]).toBeGreaterThan(200);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
});
