import { describe, expect, it, vi } from 'vitest';
import { skillMotionFrame, SKILL_EFFECT_DURATION_MS, type SkillEffectKind } from '../../protocol/src/skill-effects';
import { drawSkillEffect } from '../../../scripts/video/skill-effects';

const kinds: SkillEffectKind[] = ['guard', 'inspect', 'poison', 'shot', 'wolf', 'mimic', 'heal', 'gift', 'badge'];
const box = (p: ReturnType<typeof skillMotionFrame>['action']) => {
  const angle = p.rotation * Math.PI / 180;
  const half = p.size * (Math.abs(Math.cos(angle)) * Math.abs(p.scaleX) + Math.abs(Math.sin(angle)) * Math.abs(p.scaleY)) / 2;
  const halfY = p.size * (Math.abs(Math.sin(angle)) * Math.abs(p.scaleX) + Math.abs(Math.cos(angle)) * Math.abs(p.scaleY)) / 2;
  return { left: p.x - half, right: p.x + half, top: p.y - halfY, bottom: p.y + halfY };
};

describe('shared paired-atlas skill motion', () => {
  it('gives guard a preparatory brace, exactly two contact frames, recoil and tangential sparks', () => {
    const frames = Array.from({ length: Math.ceil(SKILL_EFFECT_DURATION_MS * 30 / 1000) }, (_, i) => skillMotionFrame('guard', i * 1000 / 30));
    expect(frames.flatMap((frame, i) => frame.contactFlash ? [i] : [])).toEqual([12, 13]);
    expect([frames[3].phase, frames[9].phase, frames[12].phase, frames[16].phase, frames[25].phase]).toEqual(['prepare', 'approach', 'contact', 'recoil', 'settle']);
    expect(frames[12].action.scaleX).toBeLessThan(1);
    expect(frames[16].impact.opacity).toBeGreaterThan(0);
    expect(frames[16].impact.y).toBeLessThan(frames[13].impact.y);
    expect(frames[24].impact.opacity).toBe(0);
    expect(skillMotionFrame('guard', SKILL_EFFECT_DURATION_MS).visible).toBe(false);
  });
  it('keeps full images inside the declared extended area and clear of face and lower identity at 30 fps', () => {
    for (const kind of kinds) for (let frame = 0; frame < SKILL_EFFECT_DURATION_MS; frame += 5) {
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
    expect(skillMotionFrame('guard', 400).action.size).toBeGreaterThanOrEqual(.55);
    expect(skillMotionFrame('badge', 400).action.size).toBeLessThan(skillMotionFrame('guard', 400).action.size);
    expect(new Set(kinds.map((kind) => JSON.stringify(skillMotionFrame(kind, 200).action))).size).toBe(kinds.length);
  });
  it('canvas uses the same coordinates and independently draws both actual atlas layers at contact', () => {
    const actions = { width: 300, height: 300 }, impacts = { width: 300, height: 300 };
    const g = { save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(), drawImage: vi.fn(), globalAlpha: 1 };
    drawSkillEffect(g as unknown as CanvasRenderingContext2D, {} as typeof Path2D, 'guard', 400, 10, 20, 430, { actions, impacts } as never);
    const motion = skillMotionFrame('guard', 400);
    expect(g.drawImage).toHaveBeenCalledTimes(2);
    expect(g.drawImage.mock.calls[0][0]).toBe(actions);
    expect(g.drawImage.mock.calls[1][0]).toBe(impacts);
    expect(g.translate.mock.calls[0]).toEqual([10 + 430 * motion.action.x, 20 + 430 * motion.action.y]);
    expect(g.translate.mock.calls[1]).toEqual([10 + 430 * motion.impact.x, 20 + 430 * motion.impact.y]);
  });
});
