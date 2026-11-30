import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { drawActionCard } from '../../../scripts/video/action-card';
import type { GameEvent } from '@werewolf/protocol';

const { createCanvas } = createRequire(import.meta.url)('@napi-rs/canvas');
const event: GameEvent = { seq: 11, day: 1, phase: 'night', type: 'guard.protect', audience: [8], text: 'synthetic', payload: { target: 6 } };

describe('authorized tabletop action card', () => {
  it('does not draw or format a target for another seat or a future event', () => {
    const canvas = createCanvas(600, 300), g = canvas.getContext('2d');
    const atlas = createCanvas(300, 300), format = vi.fn((seat: number) => `${seat}号`);
    const before = canvas.toBuffer('image/png');
    expect(drawActionCard(g, atlas, event, { kind: 'seat', seat: 1 }, 11, '守护', format, 300, 150)).toBeNull();
    expect(drawActionCard(g, atlas, event, { kind: 'god' }, 10, '守护', format, 300, 150)).toBeNull();
    expect(format).not.toHaveBeenCalled();
    expect(canvas.toBuffer('image/png').equals(before)).toBe(true);
  });
  it('uses the authorized target and stays within the agreed card dimensions', () => {
    const canvas = createCanvas(700, 300), g = canvas.getContext('2d'), atlas = createCanvas(300, 300);
    const format = vi.fn((seat: number) => `${seat}号`);
    const bounds = drawActionCard(g, atlas, event, { kind: 'seat', seat: 8 }, 11, '守护', format, 350, 150);
    expect(format).toHaveBeenCalledExactlyOnceWith(6);
    expect(bounds).toMatchObject({ height: 112, width: 340 });
    expect(bounds!.x + bounds!.width / 2).toBe(350);
    const english = drawActionCard(g, atlas, { ...event, type: 'badge.transfer', audience: 'public', payload: { to: 12 } }, { kind: 'spectator' }, 11, 'Transfer badge', (seat) => `Seat ${seat}`, 350, 150, 'en');
    expect(english!.width).toBeGreaterThanOrEqual(340);
    expect(english!.width).toBeLessThanOrEqual(475);
    expect(() => drawActionCard(g, atlas, event, { kind: 'god' }, 11, '守护', () => 'a'.repeat(500), 350, 150)).toThrow(/exceeds/);
  });
});
