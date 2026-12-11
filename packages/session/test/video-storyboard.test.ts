import { expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readStoryboard, storyboardCaptions, storyboardFrames, type Board, type Sequence } from '../../../scripts/video/storyboard';
import type { Script } from '../../../scripts/video/project';

const board: Board = {
  images: { hall: 'hall.png' }, portraits: { 1: { image: 'hall', column: 0, columns: 1 } },
  scenes: [{ id: 'a', hold: 30, shots: [{ at: 0, mode: 'solo', seats: [1] }] }]
};
const script: Script = { roomId: 'sample', presetName: 'sample', perspective: 'god', status: 'ended', chapters: [], result: {},
  cast: [{ seat: 1, name: 'A', role: 'villager', roleName: '平民', factionName: '好人', voiceKey: 'a' }],
  events: [{ type: 'badge.transfer', sourceSeq: 4, day: 1, phase: 'day', audience: 'public', text: '', spoken: true, data: { to: 1 } }] };
const unit = { clip: { type: 'speech', sourceSeq: 3 }, item: { id: 'a' }, frames: 60 } as Sequence;

it('keeps the reviewed order, forbids revealing roles to a player or using a future transfer', () => {
  const frames = (b = board, s = script) => storyboardFrames(b, 'horizontal', s, [unit]);
  expect(frames()).toEqual([90]);
  expect(unit.frames).toBe(60);
  expect(() => frames(board, { ...script, perspective: 'player' })).toThrow(/god-view/);
  expect(() => frames({ ...board, scenes: [] })).toThrow(/order/);
  for (const mode of ['vote', 'badge'] as const) {
    expect(() => frames({ ...board, scenes: [{ ...board.scenes[0], shots: [{ at: 0, mode }] }] })).toThrow();
  }
  const late = { at: 90, mode: 'solo' as const, seats: [1] };
  expect(() => frames({ ...board, scenes: [{ ...board.scenes[0], shots: [...board.scenes[0].shots, late] }] })).toThrow(/outside/);
});

it('uses word times and preserves punctuation and seat lists in the burned and sidecar captions', () => {
  const text = '三、一、七三狼，行为、徽链、遗言三线闭合。';
  const cues = storyboardCaptions([...text].map((ch, i) => ({ text: ch, begin_time: i * 250, end_time: i * 250 + 180 })), 5.25);
  expect(cues.map(c => c.text).join('')).toBe(text);
  expect(cues[0].text).toMatch(/^三、一、七/);
  expect(cues[0].end).toBeLessThanOrEqual(cues[1].start);
  expect(cues.at(-1)!.end).toBeLessThanOrEqual(5.25);
});

it('invalidates a rendered edition after replacing an image or its score in place', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'storyboard-'));
  try {
    const file = join(dir, 'board.json'), image = join(dir, 'hall.png'), score = join(dir, 'score.wav');
    await writeFile(file, JSON.stringify({ ...board, score: 'score.wav' }));
    await writeFile(image, 'image'); await writeFile(score, 'score');
    const first = await readStoryboard(file);
    await writeFile(image, 'other');
    const second = await readStoryboard(file);
    expect(second.digest).not.toBe(first.digest);
    await writeFile(score, 'other');
    expect((await readStoryboard(file)).digest).not.toBe(second.digest);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
