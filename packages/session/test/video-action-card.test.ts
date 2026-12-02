import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { actionCardForClip, actionCardLabel, drawActionCard } from '../../../scripts/video/action-card';
import { replay } from '../../../scripts/video/replay';
import { speakerIdentity } from '../../../scripts/video/speaker';
import type { GameEvent } from '@werewolf/protocol';
import type { Script, TimedClip } from '../../../scripts/video/project';

const { createCanvas } = createRequire(import.meta.url)('@napi-rs/canvas');
const event: GameEvent = { seq: 11, day: 1, phase: 'night', type: 'guard.protect', audience: [8], text: 'synthetic', payload: { target: 6 } };

describe('authorized tabletop action card', () => {
  it('selects only the current authorized recorded event, including replay boundaries', () => {
    const fact = { sourceSeq: event.seq, day: event.day, phase: event.phase, type: event.type, audience: event.audience, text: event.text, data: event.payload, spoken: true };
    const script = { perspective: 'player', playerSeat: 8, events: [fact] } as Script;
    const clip = { sourceSeq: 11, type: 'guard.protect', data: {} } as TimedClip;
    expect(actionCardForClip(script, clip)?.kind).toBe('guard');
    expect(actionCardForClip({ ...script, playerSeat: 1 }, clip)).toBeNull();
    expect(actionCardForClip(script, { ...clip, data: { replayThrough: 10 } })).toBeNull();
    expect(actionCardForClip(script, { ...clip, data: { presentationOnly: true } })).toBeNull();
    expect(actionCardForClip(script, { ...clip, type: 'speech' })).toBeNull();
    expect(actionCardForClip({ ...script, perspective: 'spectator' }, clip)).toBeNull();
    expect(actionCardLabel('badge', 'en')).toBe('Pass badge');
    expect(actionCardLabel('inspect', 'ja')).toBe('占い');
  });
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
  it('discloses only the authorized, current seer alignment and never an action provenance label', () => {
    const fact = { sourceSeq: 11, day: 1, phase: 'night', type: 'seer.result', audience: [8], text: '', data: { target: 6, result: 'wolf', role: 'hunter' } };
    const script = { perspective: 'player', playerSeat: 8, cast: [{ seat: 8, name: 'A', role: 'seer', roleName: '预言家' }, { seat: 6, name: 'B', role: 'unknown' }], events: [fact] } as unknown as Script;
    const clip = { sourceSeq: 11, type: 'seer.result', data: {} } as TimedClip;
    expect(actionCardForClip(script, clip)?.result).toBe('wolf'); expect(replay(script, 11).alignments.get(6)).toBe('wolf'); expect(replay(script, 11).revealed.has(6)).toBe(false);
    expect(actionCardForClip(script, { ...clip, data: { replayThrough: 10 } })).toBeNull(); expect(replay(script, 10).alignments.has(6)).toBe(false);
    expect(actionCardForClip({ ...script, playerSeat: 1 }, clip)).toBeNull(); expect(replay({ ...script, playerSeat: 1 }, 11).alignments.has(6)).toBe(false);
    fact.data.result = 'good'; expect(actionCardForClip(script, clip)?.result).toBe('good'); expect(replay(script, 11).alignments.get(6)).toBe('good');
    fact.data.result = ''; expect(actionCardForClip(script, clip)?.result).toBeUndefined(); expect(replay(script, 11).alignments.has(6)).toBe(false);
    for (const locale of ['zh-CN', 'en', 'ja']) expect(speakerIdentity(script, { ...clip, type: 'hosting.choice', seat: 8, data: { systemFallback: true } }, locale).marker).toBe('');
  });
});
