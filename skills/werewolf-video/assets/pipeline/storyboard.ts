import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { attachCaptionPunctuation, captionBreaks, clauseEnd } from './caption-breaks';
import { readPcm } from './audio';
import { fields } from './compile-edit';
import { fileDigest } from './integrity';
import type { Clip, Script } from './project';
import type { StoryCard } from './vertical-scene';
import { createPainter } from './storyboard-scene';

const modes = ['art', 'solo', 'split', 'cast', 'title', 'vote', 'badge'] as const;
export interface Shot {
  at: number;
  mode: typeof modes[number];
  seats?: number[];
  image?: string;
  glint?: { x: number; y: number; at: number };
  zoom?: number;
  x?: number;
  y?: number;
  caption?: 'headline' | 'detail' | 'both';
}
export interface Board {
  images: Record<string, string>;
  portraits: Record<number, { image: string; column: number; columns: number }>;
  scenes: { id: string; hold: number; shots: Shot[] }[];
  score?: string;
}
export interface Sequence {
  item: { id: string; storyCard?: StoryCard };
  clip: Clip;
  frames: number;
  captions: { text: string; start: number; end: number }[];
}

export async function readStoryboard(file: string) {
  const raw = await readFile(file);
  const board: Board = JSON.parse(raw.toString());
  fields(board, ['images', 'portraits', 'scenes', 'score'], 'storyboard');
  const digest = createHash('sha256').update(raw);
  for (const name of ['./storyboard.ts', './storyboard-scene.ts']) digest.update(await readFile(new URL(name, import.meta.url)));
  const asset = async (path: string) => {
    assert(typeof path === 'string' && path.trim(), 'Expected local asset path');
    const absolute = resolve(dirname(file), path);
    digest.update(await fileDigest(absolute));
    return absolute;
  };
  assert(board.images?.hall && board.portraits && Array.isArray(board.scenes) && board.scenes.length, 'Missing storyboard assets or scenes');
  for (const [id, path] of Object.entries(board.images)) board.images[id] = await asset(path);
  if (board.score !== undefined) board.score = await asset(board.score);
  for (const portrait of Object.values(board.portraits)) {
    fields(portrait, ['image', 'column', 'columns'], 'portrait');
    assert(Object.hasOwn(board.images, portrait.image) && Number.isInteger(portrait.columns) && Number.isInteger(portrait.column)
      && portrait.column >= 0 && portrait.column < portrait.columns, 'Invalid portrait crop');
  }
  return { board, digest: digest.digest('hex') };
}

// Bind every cut to the reviewed item order. Holds extend the tail only, never the spoken word timings.
export function storyboardFrames(board: Board, format: string, script: Script, units: Sequence[]) {
  assert(format === 'horizontal' && script.status === 'ended' && script.perspective === 'god' &&
    (script.locale || 'zh-CN') === 'zh-CN' && (script.uiLocale || 'zh-CN') === 'zh-CN', 'Expected a completed Chinese god-view landscape edit');
  assert.deepEqual(board.scenes.map(s => s.id), units.map(u => u.item.id), 'Storyboard and edit order differ');
  const cast = script.cast.map(c => c.seat);
  for (const seat of cast) assert(board.portraits[seat], 'Missing portrait for seat ' + seat);
  return units.map(({ clip, item, frames }, index) => {
    const scene = board.scenes[index];
    fields(scene, ['id', 'hold', 'shots'], 'scene');
    assert(Number.isInteger(scene.hold) && scene.hold >= 0 && scene.hold <= 300, 'Invalid tail hold');
    const length = frames + scene.hold;
    assert(Array.isArray(scene.shots) && scene.shots[0]?.at === 0, 'First shot must start at frame zero');
    let prev = -1;
    for (const shot of scene.shots) {
      fields(shot, ['at', 'mode', 'seats', 'image', 'zoom', 'x', 'y', 'caption', 'glint'], 'shot');
      assert(Number.isInteger(shot.at) && shot.at > prev && shot.at < length, 'Shot outside scene ' + item.id);
      prev = shot.at;
      assert(modes.includes(shot.mode), 'Invalid shot mode');
      if (shot.image !== undefined || shot.mode === 'art') assert(shot.image && Object.hasOwn(board.images, shot.image), 'Unknown illustration');
      if (shot.mode === 'vote') assert(shot.at === 0 && clip.type === 'vote.result' && clip.data.rows?.length === 2 && clip.data.outcome === 'exile', 'Expected two-target exile tally');
      if (shot.mode === 'badge') assert(script.events.some(e => e.type === 'badge.transfer' && e.sourceSeq <= clip.sourceSeq && e.data.to), 'No prior badge transfer');
      if (shot.mode === 'title' || shot.caption !== undefined) assert(item.storyCard?.headline, 'Expected a reviewed story card');
      if (shot.caption !== undefined) assert(['headline','detail','both'].includes(shot.caption));
      const seats = shot.seats ?? [];
      assert(Array.isArray(seats) && seats.every(n => cast.includes(n)) && new Set(seats).size === seats.length, 'Invalid shot seats');
      if (shot.mode === 'solo') assert.equal(seats.length, 1);
      if (shot.mode === 'split') assert.equal(seats.length, 2);
      if (shot.mode === 'cast') assert(seats.length >= 2 && seats.length <= 5);
      if (shot.glint !== undefined) {
        fields(shot.glint, ['x', 'y', 'at'], 'glint');
        const { x, y, at } = shot.glint;
        assert(shot.mode === 'art' && [x, y].every(v => Number.isFinite(v) && v >= 0 && v <= 1)
          && Number.isInteger(at) && at >= 0 && shot.at + at < length, 'Invalid illustration glint');
      }
      for (const v of [shot.x, shot.y]) if (v !== undefined) assert(Number.isFinite(v) && v >= 0 && v <= 1);
      if (shot.zoom !== undefined) assert(Number.isFinite(shot.zoom) && shot.zoom >= 1 && shot.zoom <= 3);
    }
    return length;
  });
}

// Score the full line, so the last few characters are never orphaned by a greedy break.
export function storyboardCaptions(source: { text: string; begin_time: number; end_time: number }[], duration: number) {
  const words = attachCaptionPunctuation(source);
  for (let i = 1; i < words.length; i++) {
    if (words[i].text.startsWith('——') && words[i].text.length > 2) {
      words[i - 1].text += '——';
      words[i].text = words[i].text.slice(2);
    }
  }
  const fullText = words.map(w => w.text).join('');
  const legal = captionBreaks(fullText, 'zh-CN');
  for (const dash of fullText.matchAll(/——/gu)) legal.add(dash.index + 2);
  const path = new Array<number>(words.length + 1).fill(Infinity);
  const previous = new Array<number>(words.length + 1).fill(0);
  path[0] = 0;
  let offset = 0;
  for (let end = 1; end <= words.length; end++) {
    const last = words[end - 1];
    offset += last.text.length;
    if (end < words.length && (!legal.has(offset) || last.text.endsWith('、'))) continue;
    let phrase = '';
    for (let i = end - 1; i >= 0; i--) {
      phrase = words[i].text + phrase;
      if (phrase.length > 26 && path[end] < Infinity) break;
      const seconds = (last.end_time - words[i].begin_time) / 1000;
      const cost = path[i] + 2 + ((phrase.length - 14) / 6) ** 2 + Math.max(0, 1.25 - seconds) * 12
        + Math.max(0, seconds - 3.7) * 3 + Math.max(0, phrase.length - 22) * 5
        + (/[。！？].{2,}/u.test(phrase) ? 5 : 0)
        + (end === words.length || phrase.endsWith('——') ? 0 : [10, 1, 0][clauseEnd(phrase)]);
      if (cost < path[end]) { path[end] = cost; previous[end] = i; }
    }
  }
  const cues: Sequence['captions'] = [];
  for (let end = words.length; end;) {
    const start = previous[end];
    const cue = { text: words.slice(start, end).map(w => w.text).join(''), start: Math.max(0, words[start].begin_time / 1000 - .06),
      end: Math.min(duration, words[end - 1].end_time / 1000 + .12, cues[0]?.start ?? duration) };
    assert(cue.end > cue.start, 'Invalid dialogue cue');
    cues.unshift(cue);
    end = start;
  }
  return cues;
}

export async function encode(file: string, codec: string[], frames: number, paint: (frame: number) => Buffer) {
  const partial = file + '.partial.mp4';
  const encoder = spawn(process.env.FFMPEG_PATH || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '1920x1080', '-framerate', '30', '-i', 'pipe:0', '-an', ...codec, partial],
    { windowsHide: true, stdio: ['pipe','ignore','pipe'] });
  let errors = '';
  encoder.stderr.on('data', b => { errors = (errors + b).slice(-3000); });
  const done = new Promise<void>((ok, fail) => {
    encoder.on('error', fail);
    encoder.on('close', code => code === 0 ? ok() : fail(Error('Storyboard encoder failed ' + errors)));
  });
  // The canvas reuses its native pixel memory. Snapshot before the next frame is painted.
  function* pixels() {
    for (let i = 0; i < frames; i++) yield Buffer.from(paint(i));
  }
  try { await Promise.all([done, pipeline(pixels(), encoder.stdin)]); }
  catch (error) { encoder.kill(); throw error; }
  await rename(partial, file);
}

export async function prepareStoryboard(file: string, format: string, script: Script, units: Sequence[]) {
  const { board, digest } = await readStoryboard(file);
  const lengths = storyboardFrames(board, format, script, units);
  const totalFrames = lengths.reduce((a, b) => a + b, 0);
  assert(totalFrames <= 720 * 30, 'Storyboard exceeds 720 seconds');
  const music = board.score ? await readPcm(board.score) : undefined;
  if (music) assert(music.sampleRate === 24000 && music.samples.length === totalFrames * 800, 'Expected frame-aligned 24 kHz mono score');
  const draw = await createPainter(board, script);
  lengths.forEach((frames, i) => { units[i].frames = frames; });
  const paint = (i: number, frame: number) => draw(units[i], board.scenes[i].shots, frame);
  return {
    digest, totalFrames, paint,
    summary: { storyboard: digest, holds: board.scenes.map(s => s.hold), score: !!music },
    mix(pcm: Buffer) {
      if (!music) return;
      // Preserve dialogue samples. Ease the accompaniment down at high dialogue peaks.
      for (let i = 0; i < music.samples.length; i++) {
        const voice = pcm.readInt16LE(2 * i);
        const headroom = Math.max(0, 32767 - Math.abs(voice));
        pcm.writeInt16LE(voice + Math.round(music.samples[i] * headroom / 32767), 2 * i);
      }
    },
    async renderAll(folder: string, codec: string[], identity: string) {
      const cached = new Set<number>();
      const count = Math.min(4, Math.max(1, Math.floor(availableParallelism() / 3)), units.length);
      const groups = Array.from({ length: count }, () => ({ load: 0, tasks: [] as RenderTask[] }));
      for (const [index, { clip, frames, captions, item }] of units.entries()) {
        const output = resolve(folder, String(index).padStart(3, '0') + '.mp4'), key = identity + '-' + index;
        try {
          const saved = JSON.parse(await readFile(output + '.json', 'utf8'));
          if (saved.key === key && saved.sha256 === await fileDigest(output)) { cached.add(index); continue; }
        } catch { /* Missing or stale segment. */ }
        const group = groups.reduce((a, b) => a.load <= b.load ? a : b);
        group.tasks.push({ unit: { clip, frames, captions, item }, index, key, output });
        group.load += frames;
      }
      const results = await Promise.allSettled(groups.filter(g => g.load).map(({ tasks }) => runPainter({ tasks, board, script, codec })));
      for (const result of results) if (result.status === 'rejected') throw result.reason;
      return cached;
    }
  };
}

interface RenderTask { unit: Sequence; index: number; key: string; output: string }
interface PaintJob { tasks: RenderTask[]; board: Board; script: Script; codec: string[] }

// A separate canvas per renderer keeps frame generation off the encoder's event loop.
async function runPainter(job: PaintJob) {
  const p = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--paint'], {
    windowsHide: true, stdio: ['pipe', 'inherit', 'inherit']
  });
  await new Promise<void>((ok, fail) => {
    p.on('error', fail); p.stdin.on('error', fail);
    p.on('close', code => code === 0 ? ok() : fail(Error('Storyboard painter exited with ' + code)));
    p.stdin.end(JSON.stringify(job));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--paint') {
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) input += chunk;
  const { tasks, board, script, codec } = JSON.parse(input) as PaintJob;
  const draw = await createPainter(board, script);
  for (const { unit, index, output, key } of tasks) {
    await encode(output, codec, unit.frames, frame => draw(unit, board.scenes[index].shots, frame).data());
    await writeFile(output + '.json', JSON.stringify({ key, sha256: await fileDigest(output) }));
    console.log(JSON.stringify({ painted: unit.item.id, frames: unit.frames }));
  }
}
