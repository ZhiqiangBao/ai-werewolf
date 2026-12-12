import { renderWave, stillSceneArgs } from './render-wave';
import { readProjectEncodingEnvironment, stillSceneRevision, captionRevision, resolveVideoLayout } from './production-settings';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { clipVoiceProfile, buildClips, loadScript, dataDir, type Clip, type Script, type TimedClip, type VoiceCatalog } from './project';
import { assertAudioVoiceControl, assertCurrentClipVoiceControls } from './clip-voice-controls';
import { assertPlayerRawAudio } from './player-audio-provenance';
import { assertPlayerSources, fileDigest } from './integrity';
import { readPcm, wavHeader } from './audio';
import { inspectAudio } from './audio-inspection';
import { effectiveAudioAlignment } from './audio-alignment';
import { captionsFromWords, captionContent, sourceCaptionWords, srtDocument, seatMentionCues } from './timeline';
import { formatAssDocument } from './captions';
import { wrapEnglishCaption } from './english-captions';
import { isPlayerSpeech, portraitEffectRevision, portraitSkillLayer, verticalScene, writeVerticalMentionLayers, writePortraitSkillFrames, type StoryCard } from './vertical-scene';
import { createSceneRenderer, sceneVersion } from './scene';
import { readJob } from './compile-edit';
import { prepareStoryboard, storyboardCaptions } from './storyboard';
import { prepareStage } from './stage';
import { encodingSettings, videoEncodingArgs, verifyEncodingRate, applyEncodingOptions, applyEncodingCli } from './encoding';
import { videoPerspectiveLabel, verticalVideoTitle } from './video-perspective';
import { videoAudioLanguage, videoUiLocale, videoRole } from './video-locale';
import { clipSkillEffect, videoEffectVersion } from './video-effect';
import { SKILL_EFFECT_DURATION_MS } from '../../packages/protocol/src/skill-effects';
import { sceneTransition, sceneFadeFilters, transitionDescription } from './transitions';

const require = createRequire(import.meta.url);
const { createCanvas, loadImage } = require(process.env.VIDEO_CANVAS_MODULE || '@napi-rs/canvas');
const hash = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const version = 'edited-video-v10-war-report';
type Cue = { text: string; start: number; end: number };
type SourceItem = { kind: 'source'; id: string; sourceClipId: string; wordStart: number; wordEnd: number; quote: string; audioSha256: string; timingSha256?: string; storyCard?: StoryCard };
type NarrationItem = { kind: 'narration'; id: string; text: string; afterSourceSeq: number; storyCard?: StoryCard };
type Item = SourceItem | NarrationItem;
interface Selection { roomId: string; sourceSha256: string; reviewed: boolean; theme: string; items: Item[]; review?: any; reviewBinding?: string }
interface NarrationClip { id: string; text: string; audioFile: string; audioSha256: string; model: string; voice: string; afterSourceSeq: number }
interface NarrationManifest { roomId: string; sourceSha256: string; clips: NarrationClip[] }
interface Prepared { item: Item; clip: Clip; pcm: Int16Array; words?: { text: string; begin_time: number; end_time: number }[]; frames: number; captions: Cue[]; audioSha256: string; audioFile: string; model: string; voice: string; alignment: unknown; mentions: ReturnType<typeof seatMentionCues>; cut?: unknown }
const within = (parent: string, child: string) => { const r = relative(parent, child); return !r || (!r.startsWith('..') && !isAbsolute(r)); };
/** Preserve word times while assigning only adjacent original punctuation to the excerpt. */
export function excerptSourceWords<T extends { text: string }>(source: string, mapped: T[], startWord: number, endWord: number, quote: string) {
  assert(mapped.map(w => w.text).join('') === source, 'Mapped words differ from source text');
  assert(Number.isInteger(startWord) && Number.isInteger(endWord) && startWord >= 0 && endWord > startWord && endWord <= mapped.length, 'Invalid word range');
  const chars = Array.from(source), rawStart = mapped.slice(0, startWord).reduce((n, w) => n + Array.from(w.text).length, 0);
  const rawEnd = rawStart + mapped.slice(startWord, endWord).reduce((n, w) => n + Array.from(w.text).length, 0);
  const spoken = (c: string) => /[\p{L}\p{N}]/u.test(c);
  let maxStart = rawStart; while (maxStart < rawEnd && !spoken(chars[maxStart])) maxStart++;
  let minEnd = rawEnd; while (minEnd > rawStart && !spoken(chars[minEnd - 1])) minEnd--;
  let maxEnd = rawEnd; while (maxEnd < chars.length && !spoken(chars[maxEnd])) maxEnd++;
  const length = Array.from(quote).length; let charStart = -1, charEnd = -1;
  for (let a = rawStart; a <= maxStart; a++) { const b = a + length; if (b >= minEnd && b <= maxEnd && chars.slice(a, b).join('') === quote) { charStart = a; charEnd = b; break; } }
  assert(charStart >= 0, 'Quote differs from word range');
  const words = mapped.slice(startWord, endWord).map(w => ({ ...w }));
  if (words.length === 1) words[0].text = chars.slice(charStart, charEnd).join('');
  else {
    const firstEnd = rawStart + Array.from(words[0].text).length;
    const lastStart = rawEnd - Array.from(words.at(-1)!.text).length;
    words[0].text = chars.slice(charStart, firstEnd).join('');
    words.at(-1)!.text = chars.slice(lastStart, charEnd).join('');
  }
  assert.equal(words.map(w => w.text).join(''), quote, 'Excerpt reconstruction failed');
  return { words, charStart, charEnd, rawStart, rawEnd, edgePunctuationFromSource: { removedStart: chars.slice(rawStart, charStart).join(''), removedEnd: chars.slice(charEnd, rawEnd).join(''), addedEnd: chars.slice(rawEnd, charEnd).join('') } };
}
function storyCheck(story: StoryCard | undefined, script: Script) {
  if (!story) return;
  assert(typeof story.headline === 'string' && story.headline.trim() && story.headline.length <= 100, 'Invalid story headline');
  assert(story.detail === undefined || (typeof story.detail === 'string' && story.detail.length <= 180), 'Invalid story detail');
  assert(story.focusSeats === undefined || (Array.isArray(story.focusSeats) && story.focusSeats.length <= 3 && new Set(story.focusSeats).size === story.focusSeats.length && story.focusSeats.every(n => Number.isInteger(n) && script.cast.some(c => c.seat === n))), 'Invalid story focus seats');
}
function ass(cues: Cue[], format: 'vertical' | 'horizontal', phase: string) {
  const canvas = createCanvas(4, 4), g = canvas.getContext('2d');
  const width = format === 'vertical' ? 900 : 1380, font = format === 'vertical' ? 54 : 36;
  const at = (t: number) => { const n = Math.round(t * 100); return `${Math.floor(n / 360000)}:${String(Math.floor(n / 6000) % 60).padStart(2, '0')}:${String(Math.floor(n / 100) % 60).padStart(2, '0')}.${String(n % 100).padStart(2, '0')}`; };
  const body = cues.map(c => {
    const text = c.text.trim();
    let lines = /[\u3040-\u30ff\u3400-\u9fff]/u.test(text) ? Array.from(text).reduce((result: string[], ch) => { const last = result.length - 1; if (result[last].length >= (format === 'vertical' ? 15 : 32)) result.push(ch); else result[last] += ch; return result; }, ['']) : wrapEnglishCaption(text, format === 'vertical' ? 34 : 54).split('\n');
    g.font = `bold ${font}px "Noto Sans SC"`;
    if (format === 'vertical' && lines.some((l: string) => g.measureText(l).width > width)) {
      lines = lines.flatMap((l: string) => g.measureText(l).width > width ? wrapEnglishCaption(l, 30).split('\n') : [l]);
    }
    if (lines.length > 3) {
      const words = c.text.trim().split(/\s+/); let best: string[] = [c.text.trim()], bestWidth = Infinity;
      for (let a = 1; a < words.length; a++) for (let b = a + 1; b < words.length; b++) {
        const candidate = [words.slice(0, a).join(' '), words.slice(a, b).join(' '), words.slice(b).join(' ')];
        const maximum = Math.max(...candidate.map(l => g.measureText(l).width));
        if (maximum < bestWidth) { best = candidate; bestWidth = maximum; }
      }
      lines = best;
    }
    const longest = Math.max(...lines.map((l: string) => g.measureText(l).width), 1);
    const size = Math.min(font, Math.floor(font * width / longest));
    assert(size >= 24 && lines.length <= 3, 'Caption cannot fit on screen');
    const content = lines.join('\\N').replace(/[{}]/g, '').replace(/\r/g, '');
    return `Dialogue: 0,${at(c.start)},${at(c.end)},Default,,0,0,0,,{\\fs${size}\\pos(${format === 'vertical' ? '540,1450' : '1159,960'})}${content}`;
  }).join('\n');
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${format === 'vertical' ? 1080 : 1920}\nPlayResY: ${format === 'vertical' ? 1920 : 1080}\nWrapStyle: 2\n\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\nStyle: Default,Noto Sans SC,${font},${format === 'horizontal' && phase !== 'night' ? '&H00363E26' : '&H00FFFFFF'},&H00FFFFFF,${format === 'horizontal' && phase !== 'night' ? '&H00E7F5FB' : format === 'horizontal' ? '&H00351E10' : '&H00101010'},&H00000000,-1,0,0,0,100,100,0,0,1,${format === 'horizontal' ? (phase === 'night' ? 2 : 1) : 4},${format === 'horizontal' && phase !== 'night' ? 0 : 1},8,0,0,0,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${body}\n`;
}
async function run(args: string[], cwd: string) {
  return await new Promise<string>((done, fail) => {
    const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); let log = '';
    child.stdout.on('data', b => { log = (log + b).slice(-10000); }); child.stderr.on('data', b => { log = (log + b).slice(-10000); });
    child.on('error', fail); child.on('close', code => code === 0 ? done(log) : fail(Error(`ffmpeg exited ${code}: ${log}`)));
  });
}
async function landscape(image: Buffer, story: StoryCard | undefined, script: Script) {
  const canvas = createCanvas(1920, 1080), g = canvas.getContext('2d'); g.drawImage(await loadImage(image), 0, 0);
  g.fillStyle = '#172a31'; g.beginPath(); g.roundRect(1434, 130, 454, 790, 26); g.fill();
  const paragraph = (value: string, x: number, y: number, max: number, size: number, color: string) => {
    g.font = `bold ${size}px Arial`; g.fillStyle = color; let line = '';
    for (const word of value.split(/\s+/)) { const next = line ? `${line} ${word}` : word; if (line && g.measureText(next).width > max) { g.fillText(line, x, y); y += size * 1.35; line = word; } else line = next; }
    if (line) { g.fillText(line, x, y); y += size * 1.35; } return y;
  };
  let y = 200; y = paragraph(story?.headline ?? ({ 'zh-CN': '对局精华', en: 'Match highlights', ja: '対局ハイライト' }[videoUiLocale(script.uiLocale)] ?? 'Match highlights'), 1460, y, 400, 33, '#f4d795') + 25;
  if (story?.detail) y = paragraph(story.detail, 1460, y, 400, 25, '#e3ece7') + 36;
  for (const n of story?.focusSeats ?? []) {
    const player = script.cast.find(seat => seat.seat === n)!;
    const parts = [String(n), player.name];
    if (player.role !== 'unknown') parts.push(videoRole(videoUiLocale(script.uiLocale), player.role, player.roleName));
    y = paragraph(parts.join(' · '), 1460, y, 400, 24, '#f4d795') + 12;
  }
  return canvas.toBuffer('image/png') as Buffer;
}
export async function makeEditedVideo(sourcePath: string, selectionPath: string, narrationManifestPath: string | undefined, outputPath: string, format: 'vertical' | 'horizontal', encoder: 'cpu' | 'gpu', options?: { validateOnly?: boolean; stage?: string; storyboard?: string; layout?: 'legacy' | 'war-report' }) {
  assert(!(options?.stage && options?.storyboard), 'Select one edit renderer');
  const layout = resolveVideoLayout(options?.layout);
  const sourceDir = resolve(sourcePath), output = resolve(outputPath);
  assert(!within(sourceDir, output) && !within(output, sourceDir), 'Output must be separate from source');
  assert(format === 'vertical' || format === 'horizontal'); assert(encoder === 'cpu' || encoder === 'gpu');
  const selectionBytes = await readFile(selectionPath), sourceBytes = await readFile(join(sourceDir, 'source.json'));
  const narrationBytes = narrationManifestPath ? await readFile(narrationManifestPath) : Buffer.from(JSON.stringify({ roomId: JSON.parse(sourceBytes.toString()).roomId, sourceSha256: hash(sourceBytes), clips: [] }));
  const selection = JSON.parse(selectionBytes.toString()) as Selection, narration = JSON.parse(narrationBytes.toString()) as NarrationManifest;
  const source = JSON.parse(sourceBytes.toString()) as Script, script = JSON.parse(await readFile(join(sourceDir, 'script.json'), 'utf8')) as Script;
  const clips = JSON.parse(await readFile(join(sourceDir, 'clips.json'), 'utf8')) as Clip[], voices = JSON.parse(await readFile(join(sourceDir, 'voices.json'), 'utf8')) as VoiceCatalog;
  await assertCurrentClipVoiceControls(sourceDir, clips, source, voices);
  const bound = JSON.parse(await readFile(join(sourceDir, 'avatar-theme.json'), 'utf8'));
  assert((source.perspective === 'god' || source.perspective === 'player') && script.perspective === source.perspective && source.status === 'ended' && script.status === 'ended', 'Only completed god or player projects are supported');
  assert(source.roomId === script.roomId && selection.roomId === source.roomId && narration.roomId === source.roomId && selection.sourceSha256 === hash(sourceBytes) && narration.sourceSha256 === hash(sourceBytes), 'Wrong room or source hash');
  assert(selection.reviewed === true && Array.isArray(selection.items) && selection.items.length > 0 && selection.theme === bound.theme, 'Selection or theme not reviewed');
  assert.deepEqual(script.events, source.events, 'Script changes source facts');
  assert.deepEqual(script.cast, source.cast, 'Script cast differs from authorized source');
  const expected = buildClips(script);
  assertPlayerSources(source, script, clips.map(clip => ({ ...clip, audioFile: expected.find(item => item.id === clip.id)?.audioFile ?? clip.audioFile })));
  let masterClips = new Set<string>();
  if (source.perspective === 'player') {
    assert(source.playerSeat && Number.isInteger(source.playerSeat), 'Missing player seat');
    assert.deepEqual(source, await loadScript({ roomId: source.roomId, playerSeat: source.playerSeat, dataDir }), 'Player source differs from current authorized export');
    const used = new Set(selection.items.filter((item): item is SourceItem => item.kind === 'source').map(item => item.sourceClipId));
    assert([...used].every(id => clips.some(clip => clip.id === id)), 'Selection refers to an unknown source clip');
    masterClips = await assertPlayerRawAudio(source, voices, clips.filter(clip => used.has(clip.id)).map(clip => ({ ...clip, audioFile: join(sourceDir, 'audio', `${clip.id}.wav`) })), sourceDir);
    const review = selection.review;
    assert(review && (review.approved === true || review.status === 'approved') && review.playerSeat === source.playerSeat && review.sourceSha256 === hash(sourceBytes) && review.visibleFactsOnly === true && typeof review.manuscriptSha256 === 'string' && /^[a-f0-9]{64}$/.test(review.manuscriptSha256), 'Player edit requires a source-bound approval of visible facts only');
    assert.equal(selection.reviewBinding, hash(JSON.stringify(selection.items)), 'Player edit changed after review');
  }
  assert(Array.isArray(narration.clips)); assert(new Set(narration.clips.map(c => c.id)).size === narration.clips.length, 'Duplicate narration');
  const speakerBindings = new Set(narration.clips.map(c => `${c.model}\0${c.voice}`)); assert(speakerBindings.size <= 1, 'Narration must use one model and voice');
  assert(narration.clips.every(c => c.voice !== voices.profiles.judge?.voice), 'Narration and judge must use distinct voices');
  const selected: Prepared[] = []; let lastIndex = -1, lastSeq = -1, totalFrames = 0; const ids = new Set<string>();
  for (const item of selection.items) {
    assert(typeof item.id === 'string' && item.id && !ids.has(item.id), 'Duplicate or invalid item'); ids.add(item.id); storyCheck(item.storyCard, script);
    let clip: Clip, file: string, expectedText: string, expectedHash: string, model: string, voice: string;
    if (item.kind === 'source') {
      const index = clips.findIndex(c => c.id === item.sourceClipId); assert(index > lastIndex, 'Unknown, duplicate or out-of-order source clip'); lastIndex = index;
      clip = clips[index]; assert(clip.sourceSeq >= lastSeq, 'Source sequence goes backwards'); lastSeq = clip.sourceSeq;
      file = join(sourceDir, 'audio', `${clip.id}.wav`); expectedText = clip.spokenText; expectedHash = item.audioSha256;
      model = voices.model; voice = clipVoiceProfile(voices, clip, source.locale ?? 'zh-CN').voice;
    } else {
      assert(item.kind === 'narration' && Number.isInteger(item.afterSourceSeq) && item.afterSourceSeq >= lastSeq, 'Invalid or out-of-order narration anchor');
      const event = script.events.find(e => e.sourceSeq === item.afterSourceSeq); assert(event, 'Narration anchor does not exist'); lastSeq = item.afterSourceSeq;
      const entry = narration.clips.find(c => c.id === item.id); assert(entry && entry.text === item.text && entry.afterSourceSeq === item.afterSourceSeq, 'Narration manifest mismatch');
      assert(typeof entry.model === 'string' && entry.model && typeof entry.voice === 'string' && entry.voice, 'Narration model or voice missing');
      assert(narrationManifestPath, 'Narration manifest is required for narration');
      file = resolve(dirname(resolve(narrationManifestPath)), entry.audioFile); expectedText = item.text; expectedHash = entry.audioSha256; model = entry.model; voice = entry.voice;
      clip = { id: item.id, sourceSeq: event.sourceSeq, type: 'editorial.narration', speaker: 'Narrator', voiceKey: 'commentator', text: item.text, spokenText: item.text, visibility: 'public', data: { replayThrough: event.sourceSeq }, day: event.day, phase: event.phase, chapter: script.chapters.find(chapter => chapter.day === event.day && chapter.phase === event.phase)?.title ?? `${event.phase} ${event.day}`, part: 1, parts: 1, audioFile: file };
    }
    const bytes = await readFile(file), actualHash = hash(bytes); assert(/^[a-f0-9]{64}$/.test(expectedHash) && actualHash === expectedHash, 'Audio hash mismatch');
    const meta = JSON.parse(await readFile(file + '.json', 'utf8'));
    if (item.kind === 'source') assertAudioVoiceControl(clip, meta);
    if (item.kind === 'source' && masterClips.has(clip.id)) { model = meta.model; voice = meta.voice; }
    assert.equal(meta.model, model, 'Audio model mismatch'); assert.equal(meta.voice, voice, 'Audio voice mismatch'); assert.equal(meta.text, expectedText, 'Audio text mismatch'); assert.equal(meta.bytes, bytes.length, 'Audio byte count mismatch');
    const { samples, sampleRate } = await readPcm(file); assert.equal(sampleRate, 24000, 'Expected 24 kHz PCM'); assert.equal(inspectAudio(samples, sampleRate).issues.length, 0, 'Audio waveform failed inspection');
    const choice = await effectiveAudioAlignment(file, meta, source.locale ?? 'zh-CN'); const mapped = sourceCaptionWords(choice.meta, source.locale ?? 'zh-CN');
    assert(mapped.length && mapped.every((w, i) => Number.isFinite(w.begin_time) && Number.isFinite(w.end_time) && w.begin_time >= 0 && w.end_time > w.begin_time && w.end_time <= samples.length / 24 + 1 && (!i || w.begin_time >= mapped[i - 1].begin_time && w.end_time >= mapped[i - 1].end_time)), 'Invalid word timing');
    let pcm = samples, captionMeta = choice.meta, captionWords = mapped, cut: unknown;
    if (item.kind === 'source') {
      if (item.timingSha256 !== undefined) assert.equal(item.timingSha256, hash(JSON.stringify(mapped)), 'Word timing hash mismatch');
      const { wordStart: a, wordEnd: b } = item; assert(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b > a && b <= mapped.length, 'Invalid word range');
      const first = mapped[a], last = mapped[b - 1]; assert((a === 0 || mapped[a - 1].end_time <= first.begin_time) && (b === mapped.length || last.end_time <= mapped[b].begin_time), 'Range overlaps adjacent words');
      const extracted = excerptSourceWords(clip.spokenText, mapped, a, b, item.quote); const quote = item.quote;
      const start = Math.max(0, Math.ceil(Math.max(a ? mapped[a - 1].end_time : 0, first.begin_time - 40) * 24));
      const end = Math.min(samples.length, Math.floor(Math.min(b < mapped.length ? mapped[b].begin_time : samples.length / 24, last.end_time + 40) * 24)); assert(end > start, 'Empty word range');
      pcm = samples.slice(start, end); const words = extracted.words.map(w => ({ ...w, begin_time: w.begin_time - start / 24, end_time: w.end_time - start / 24 }));
      captionWords = words;
      captionMeta = { ...choice.meta, text: quote, sentences: [{ index: 0, text: quote, words }] }; cut = { wordStart: a, wordEnd: b, firstBeginMs: first.begin_time, lastEndMs: last.end_time, sampleStart: start, sampleEnd: end, charStart: extracted.charStart, charEnd: extracted.charEnd, edgePunctuationFromSource: extracted.edgePunctuationFromSource };
    }
    const captions = options?.storyboard || options?.stage ? storyboardCaptions(captionWords, pcm.length / 24000) : captionsFromWords(captionMeta, pcm.length / 24000, source.locale ?? 'zh-CN'); assert.equal(captionContent(captions.map(c => c.text).join('')), captionContent(item.kind === 'source' ? item.quote : item.text), 'Caption text mismatch');
    const frames = Math.ceil(pcm.length / 800 + 5); totalFrames += frames; selected.push({ item, clip, pcm, frames, captions, words: options?.stage ? captionWords : undefined, audioSha256: actualHash, audioFile: file, model, voice, alignment: choice.summary ?? { method: 'provider' }, mentions: layout === 'war-report' ? seatMentionCues(captionWords, script.cast.map(p => p.seat), clip.seat) : [], cut });
  }
  const board = options?.stage ? await prepareStage(options.stage, format, script, selected) : options?.storyboard ? await prepareStoryboard(options.storyboard, format, script, selected) : undefined;
  if (board) totalFrames = board.totalFrames;
  assert(totalFrames / 30 <= 720, 'Selection exceeds 720 seconds');
  const encoding = encodingSettings({ ...await readProjectEncodingEnvironment(sourceDir), VIDEO_ENCODER: encoder === 'gpu' ? 'h264_nvenc' : 'libx264', VIDEO_REQUIRE_GPU: encoder === 'gpu' ? '1' : '0' });
  if (options?.validateOnly) { console.log(JSON.stringify({ validated: selected.length, frames: totalFrames, durationSeconds: totalFrames / 30 })); return; }
  const scenes = selected.map(c => ({ ...c.clip, frames: c.frames }));
  let effectStart = 0; const effectClips = scenes.map(scene => { const result = { ...scene, startFrame: effectStart }; effectStart += scene.frames; return result; });
  const relicHashes = layout === 'war-report' ? await Promise.all(['role-tokens-v2.webp', 'skill-actions-v2.webp', 'skill-impacts-v2.webp', 'guard-impact-cels-v3.webp'].map(name => fileDigest(resolve('apps/web/public/art/moon-village', name)))) : undefined;
  const identity = hash(JSON.stringify({ storyboard: board?.digest, version: layout === 'legacy' ? 'edited-video-v4-view-label' : version, ...(layout === 'war-report' ? { layout, captionRevision, videoEffectVersion, relicHashes } : {}), stillSceneRevision, ...(format === 'vertical' && layout === 'war-report' ? { portraitEffectRevision } : {}), encodingVersion: 'rate-v4', sceneVersion, format, encoder, encoding, source: hash(sourceBytes), selection: hash(selectionBytes), narration: hash(narrationBytes), clips: selected.map(c => ({ audio: c.audioSha256, alignment: c.alignment, cut: c.cut })) }));
  await mkdir(output, { recursive: true }); const identityFile = join(output, 'identity.json');
  try { const old = JSON.parse(await readFile(identityFile, 'utf8')); assert.equal(old.identity, identity, 'Output directory belongs to different inputs or settings'); }
  catch (e: any) { if (e.code !== 'ENOENT') throw e; const existing = await import('node:fs/promises').then(fs => fs.readdir(output)); assert(existing.length === 0, 'Output directory is not empty'); await writeFile(identityFile, JSON.stringify({ identity }, null, 2), { flag: 'wx' }); }
  await mkdir(join(output, 'segments'), { recursive: true }); await mkdir(join(output, 'output'), { recursive: true });
  await writeFile(join(output, 'encoding-settings.json'), JSON.stringify(encoding, null, 2));
  const draw = !board && format === 'horizontal' && layout === 'legacy' ? await createSceneRenderer(script, { theme: selection.theme, viewLabel: videoPerspectiveLabel(script), hideAudioPill: true, layout }) : undefined;
  const warDraw = new Map<string, Awaited<ReturnType<typeof createSceneRenderer>>>();
  const parts: Buffer[] = [], allCues: Cue[] = [], mapping: unknown[] = []; let startFrame = 0;
  async function renderStandard(i: number, c: Prepared, stem: string, timed: TimedClip) {
    const effect = format === 'vertical' && layout === 'war-report' ? clipSkillEffect(script, timed, effectClips, layout) : null;
    let image: Buffer;
    if (format === 'vertical') image = await verticalScene(c.clip, selection.theme, script, c.item.storyCard, layout, effect?.target);
    else {
      let renderer = draw;
      if (layout === 'war-report') {
        const key = JSON.stringify(c.item.storyCard ?? null);
        renderer = warDraw.get(key);
        if (!renderer) { renderer = await createSceneRenderer(script, { theme: selection.theme, viewLabel: videoPerspectiveLabel(script), hideAudioPill: true, layout, storyCard: c.item.storyCard }); warDraw.set(key, renderer); }
      }
      const plate = await renderer!({ ...c.clip, frames: c.frames, startFrame, audioDuration: c.pcm.length / 24000, audioMeta: {} as TimedClip['audioMeta'], captions: c.captions, envelope: [] });
      image = layout === 'legacy' ? await landscape(plate, c.item.storyCard, script) : plate;
    }
    const transition = sceneTransition(scenes[i], scenes[i - 1], scenes[i + 1], layout);
    const subtitles = layout === 'war-report' ? formatAssDocument(c.captions.map(cue => ({ ...cue, speech: c.clip.type === 'speech' || c.clip.type === 'wolf.chat' })), { format, layout, ...(format === 'vertical' ? { verticalCenterY: 1085, fontSize: 76 } : {}), phase: c.clip.phase, locale: source.locale, validSeats: script.cast.map(p => p.seat) }) : ass(c.captions, format, c.clip.phase), key = hash(Buffer.concat([image, Buffer.from(subtitles), Buffer.from(identity), Buffer.from(JSON.stringify({ frames: c.frames, item: c.item, transition, ...(layout === 'war-report' ? { mentions: c.mentions } : {}) }))]));
    const plate = `segments/${stem}.png`, sub = `segments/${stem}.ass`, segment = `segments/${stem}.mp4`, marker = join(output, segment + '.json');
    await writeFile(join(output, plate), image); await writeFile(join(output, sub), subtitles);
    let cached = false; try { const saved = JSON.parse(await readFile(marker, 'utf8')); cached = saved.key === key && saved.sha256 === await fileDigest(join(output, segment)); } catch { /* missing or stale */ }
    if (!cached) {
      const partial = `segments/${stem}.partial.mp4`, fade = [`ass=${sub}`, ...sceneFadeFilters(transition, c.frames)].join(',');
      const codec = videoEncodingArgs(encoding);
      const wave = format === 'vertical' && isPlayerSpeech(c.clip);
      const layers: { path: string; start: number; end: number; sequence?: boolean; x?: number; y?: number; size?: number; width?: number; height?: number; ranges?: { start: number; end: number }[] }[] = format === 'vertical' && layout === 'war-report' ? await writeVerticalMentionLayers(c.clip, selection.theme, script, c.item.storyCard, c.mentions, output, `segments/${stem}`) : [];
      if (effect) { await writePortraitSkillFrames(join(output, `segments/${stem}-effect`), effect.kind, c.frames); layers.push({ path: `segments/${stem}-effect/%03d.png`, sequence: true, ...portraitSkillLayer(), start: 0, end: SKILL_EFFECT_DURATION_MS / 1000 }); }
      const visual = stillSceneArgs(plate, fade, wave ? 'raw' : undefined, layers, layout);
      const args = ['-hide_banner', '-loglevel', 'error', '-y', ...visual, '-an', '-frames:v', String(c.frames), ...codec, '-r', '30', partial];
      if (wave) await renderWave(args, output, c.pcm, c.frames, layout); else await run(args, output);
      await rename(join(output, partial), join(output, segment)); await writeFile(marker, JSON.stringify({ key, sha256: await fileDigest(join(output, segment)) }));
    }
    return cached;
  }
  const reused = await board?.renderAll(join(output, 'segments'), videoEncodingArgs(encoding), identity);
  for (const [i, c] of selected.entries()) {
    const stem = String(i).padStart(3, '0');
    const timed = { ...c.clip, frames: c.frames, startFrame, audioDuration: c.pcm.length / 24000, audioMeta: {} as TimedClip['audioMeta'], captions: c.captions, envelope: [] };
    const cached = reused ? reused.has(i) : await renderStandard(i, c, stem, timed);
    const audio = Buffer.alloc(c.frames * 1600); for (let j = 0; j < c.pcm.length; j++) audio.writeInt16LE(c.pcm[j], j * 2); parts.push(audio);
    allCues.push(...c.captions.map(cue => ({ ...cue, start: cue.start + startFrame / 30, end: cue.end + startFrame / 30 })));
    mapping.push({ ...c.item, audioSha256: c.audioSha256, audioFile: c.audioFile, model: c.model, voice: c.voice, startFrame, frames: c.frames, sampleCount: c.pcm.length, alignment: c.alignment, cut: c.cut }); startFrame += c.frames;
    console.log(JSON.stringify({ rendered: i + 1, total: selected.length, id: c.item.id, cached }));
  }
  const pcm = Buffer.concat(parts); board?.mix(pcm); await writeFile(join(output, 'master.wav'), Buffer.concat([wavHeader(pcm.length / 2, 24000), pcm]));
  await writeFile(join(output, 'segments.ffconcat'), 'ffconcat version 1.0\n' + (options?.stage ? "file 'segments/stage.mp4'" : selected.map((_, i) => `file 'segments/${String(i).padStart(3, '0')}.mp4'`).join('\n')) + '\n');
  await writeFile(join(output, 'output', 'subtitles.srt'), srtDocument(allCues));
  const audioLanguage = videoAudioLanguage(script.locale);
  const final = `output/highlights-${format}.mp4`, partialFinal = `output/highlights-${format}.partial.mp4`;
  await run(['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', 'segments.ffconcat', '-i', 'master.wav', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', `${encoding.audioKbps}k`, '-metadata:s:a:0', `language=${audioLanguage}`, ...(format === 'vertical' ? ['-metadata', `title=${verticalVideoTitle(script)}`] : []), '-movflags', '+faststart', partialFinal], output);
  const bitrate = await verifyEncodingRate(join(output, partialFinal), encoding);
  await rename(join(output, partialFinal), join(output, final));
  const probe = await new Promise<any>((ok, fail) => { const p = spawn(process.env.FFPROBE_PATH || 'ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', final], { cwd: output, windowsHide: true }); let text = '', err = ''; p.stdout.on('data', b => { text += b; }); p.stderr.on('data', b => { err += b; }); p.on('error', fail); p.on('close', code => code === 0 ? ok(JSON.parse(text)) : fail(Error(err))); });
  const video = probe.streams.find((s: any) => s.codec_type === 'video'), audio = probe.streams.find((s: any) => s.codec_type === 'audio');
  assert(video.width === (format === 'vertical' ? 1080 : 1920) && video.height === (format === 'vertical' ? 1920 : 1080) && Number(video.nb_frames) === totalFrames && video.r_frame_rate === '30/1', 'Video frame verification failed');
  assert(audio?.tags?.language === audioLanguage && Math.abs(Number(video.duration) - Number(audio.duration)) <= 1 / 30 + .05, 'Audio/video verification failed');
  await writeFile(join(output, 'output', 'source-map.json'), JSON.stringify({ roomId: source.roomId, sourceSha256: hash(sourceBytes), identity, clips: mapping }, null, 2));
  await writeFile(join(output, 'output', 'verification.json'), JSON.stringify({ identity, format, encoding, bitrate, frames: totalFrames, sampleCount: pcm.length / 2, width: video.width, height: video.height, fps: 30, encoder, audioLanguage, videoSha256: await fileDigest(join(output, final)), bytes: (await stat(join(output, final))).size, audioGain: 1, transition: board ? board.summary : (layout === 'war-report' ? 'hard cuts at every scene and chapter boundary' : transitionDescription) + '; 5 frames silence padding', subjectiveListening: 'not-checked' }, null, 2));
}
if (process.argv[1]?.replace(/\\/g, '/').endsWith('/edited-video.ts')) {
  const opt = (name: string) => process.argv.find(x => x.startsWith(`--${name}=`))?.slice(name.length + 3);
  const jobPath = opt('job');
  if (jobPath) {
    assert(process.argv.slice(2).every(x => x === `--job=${jobPath}` || x === '--validate-only') && process.argv.slice(2).filter(x => x.startsWith('--job=')).length === 1, 'Job cannot be mixed with other flags');
    const { job, pathAt } = await readJob(jobPath, ['sourceProject', 'selection', 'narrationManifest', 'outputDir', 'format', 'encoder', 'encoding', 'layout', 'storyboard', 'stage']);
    applyEncodingOptions(job.encoding);
    const source = pathAt('sourceProject')!, selection = pathAt('selection')!, narration = pathAt('narrationManifest', false), output = pathAt('outputDir')!;
    assert((job.format === 'vertical' || job.format === 'horizontal') && (job.encoder === 'cpu' || job.encoder === 'gpu'), 'Invalid format or encoder');
    assert(job.layout === undefined || job.layout === 'legacy' || job.layout === 'war-report', 'Invalid layout');
    await makeEditedVideo(source, selection, narration, output, job.format, job.encoder, { validateOnly: process.argv.includes('--validate-only'), layout: job.layout, storyboard: pathAt('storyboard', false), stage: pathAt('stage', false) });
  } else {
    applyEncodingCli(process.argv.slice(2));
    const source = opt('source-project'), selection = opt('selection'), narration = opt('narration-manifest'), output = opt('output-dir'), format = opt('format'), encoder = opt('encoder'), layout = opt('layout');
    assert(layout === undefined || layout === 'legacy' || layout === 'war-report', 'Invalid layout');
    assert(source && selection && narration && output && (format === 'vertical' || format === 'horizontal') && (encoder === 'cpu' || encoder === 'gpu'), 'Required: --source-project --selection --narration-manifest --output-dir --format=vertical|horizontal --encoder=cpu|gpu');
    await makeEditedVideo(source, selection, narration, output, format, encoder, { validateOnly: process.argv.includes('--validate-only'), layout });
  }
}
