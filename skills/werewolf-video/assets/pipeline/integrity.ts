import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import type { Clip, Script, VoiceCatalog } from './project';
import { buildClips, splitSpeech, spokenText, validateSpeechParts, validateEnglishPossessiveClips } from './project';
import { completeHosting } from './hosting';
import { open, readFile } from 'node:fs/promises';
import { FPS, SAMPLE_RATE, loadScript, projectDir } from './project';
import { wavHeader } from './audio';

export async function fileDigest(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) hash.update(chunk);
  return hash.digest('hex');
}

/** Cross-check persisted player artifacts against the selected seat export before consuming caches. */
export async function assertAuthorizedProject(clips: Clip[]) {
  const source = JSON.parse(await readFile(`${projectDir}/source.json`, 'utf8')) as Script;
  const script = JSON.parse(await readFile(`${projectDir}/script.json`, 'utf8')) as Script;
  if (process.env.VIDEO_PLAYER_SEAT || source.perspective === 'player' || script.perspective === 'player') {
    assert(source.perspective === 'player' && script.perspective === 'player', 'Mixed player and god view artifacts');
    assert.deepEqual(source, await loadScript(), 'Player source differs from selected authorized export');
    assertPlayerSources(source, script, clips);
  } else if (!script.sample && !script.sourceOnly) {
    const spokenEntry = (clip: Clip) => [clip.id, clip.sourceSeq, clip.type, clip.seat, clip.voiceKey, clip.text, clip.spokenText];
    assert.deepEqual(clips.map(spokenEntry), buildClips(script).map(spokenEntry), 'Full audio timeline differs from the current narration');
  }
  return { source, script };
}

/** Reject stale normalized audio and altered timing metadata before consuming player clips. */
export async function assertPlayerAudio(clips: import('./project').TimedClip[]) {
  if (!process.env.VIDEO_PLAYER_SEAT) return undefined;
  const { assDocument, srtDocument } = await import('./timeline');
  const { resolveVideoLayout } = await import('./production-settings');
  const { assertPlayerRawAudio } = await import('./player-audio-provenance');
  const source = await loadScript();
  const timelineMeta = JSON.parse(await readFile(`${projectDir}/timeline.json`, 'utf8').catch(() => '{}')) as { layout?: string };
  const layout = resolveVideoLayout(timelineMeta.layout);
  const assOpts = { layout, locale: source.locale ?? 'zh-CN', validSeats: source.cast.map((c) => c.seat) };
  await assertPlayerRawAudio(source, JSON.parse(await readFile(`${projectDir}/voices.json`, 'utf8')) as VoiceCatalog, clips);
  const master = await open(`${projectDir}/master.wav`, 'r');
  const masterHash = createHash('sha256');
  let masterOffset = 0;
  async function readMaster(length: number) {
    const buffer = Buffer.alloc(length);
    let read = 0;
    while (read < length) {
      const result = await master.read(buffer, read, length - read, masterOffset + read);
      assert(result.bytesRead > 0, 'Player master audio is truncated');
      read += result.bytesRead;
    }
    masterOffset += length;
    masterHash.update(buffer);
    return buffer;
  }
  try {
    let frameCursor = 0;
    for (const clip of clips) {
      assert(Number.isSafeInteger(clip.frames) && clip.frames > 0 && clip.startFrame === frameCursor, 'Invalid player audio timing');
      frameCursor += clip.frames;
    }
    const totalSamples = frameCursor * SAMPLE_RATE / FPS;
    assert(Number.isSafeInteger(totalSamples), 'Invalid player master sample count');
    const header = wavHeader(totalSamples, SAMPLE_RATE);
    assert.deepEqual(await readMaster(header.length), header, 'Player master WAV header differs from timeline');
    assert.equal((await master.stat()).size, header.length + totalSamples * 2, 'Player master WAV size differs from timeline');
    for (const clip of clips) {
      assert.equal(clip.audioMeta.text, clip.spokenText, `Stale player audio metadata: ${clip.id}`);
      assert.deepEqual(JSON.parse(await readFile(`${clip.audioFile}.json`, 'utf8')), clip.audioMeta, `Changed player audio metadata: ${clip.id}`);
      const bytes = await readFile(`${projectDir}/audio-normalized/${clip.id}.wav`);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), clip.normalizedAudioSha256, `Stale player audio: ${clip.id}`);
      const expectedSamples = clip.frames * SAMPLE_RATE / FPS;
      assert(Number.isSafeInteger(expectedSamples), `Invalid sample count: ${clip.id}`);
      const expectedHeader = wavHeader(expectedSamples, SAMPLE_RATE);
      assert.equal(bytes.length, expectedHeader.length + expectedSamples * 2, `Invalid normalized WAV size: ${clip.id}`);
      assert.deepEqual(bytes.subarray(0, expectedHeader.length), expectedHeader, `Invalid normalized WAV header: ${clip.id}`);
      assert.deepEqual(await readMaster(expectedSamples * 2), bytes.subarray(expectedHeader.length), `Player master audio differs from authorized clip: ${clip.id}`);
      assert.equal(clip.captions.map((c) => c.text).join('').replace(/[\s\p{P}\p{S}]/gu, ''), (clip.captionSource === 'script' ? clip.text : clip.spokenText).replace(/[\s\p{P}\p{S}]/gu, ''), `Changed player subtitles: ${clip.id}`);
      assert.equal(await readFile(`${projectDir}/subtitles/${clip.id}.ass`, 'utf8'), assDocument(clip.captions, clip.phase, { ...assOpts, speech: clip.type === 'speech' || clip.type === 'wolf.chat' }), `Changed player subtitle file: ${clip.id}`);
    }
  } finally { await master.close(); }
  const cues = clips.flatMap((c) => c.captions.map((cue) => ({ ...cue, phase: c.phase, speech: c.type === 'speech' || c.type === 'wolf.chat', start: cue.start + c.startFrame / 30, end: cue.end + c.startFrame / 30 })));
  assert.equal(await readFile(`${projectDir}/subtitles/captions.ass`, 'utf8'), assDocument(cues, 'night', assOpts), 'Changed combined player subtitle file');
  assert.equal(await readFile(`${projectDir}/subtitles/captions.srt`, 'utf8'), srtDocument(cues), 'Changed player SRT file');
  return masterHash.digest('hex');
}

/** Check the final bytes against the render result and the freshly validated source and master. */
export async function assertPlayerVideo(source: Script, video: string, masterSha256: string | undefined) {
  if (source.perspective !== 'player') return;
  assert(masterSha256, 'Player master audio was not validated');
  const digest = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
  const report = JSON.parse(await readFile(`${projectDir}/output/render-report.json`, 'utf8'));
  assert.equal(report.viewHash, digest(JSON.stringify(source)), 'Video belongs to another view');
  assert.equal(report.masterSha256, masterSha256, 'Video is not bound to the validated master audio');
  assert.equal(report.videoSha256, await fileDigest(video), 'Final video differs from render report');
}

/** Refuse invented player speech before any TTS request, including prepared/sample manifests. */
export function assertPlayerSources(source: Script, script: Script, clips: Clip[]) {
  assert.deepEqual(script.events, source.events, 'Video editorial changed original game facts');
  if (script.speechParts !== undefined) validateSpeechParts(source, script.speechParts);
  if (script.englishPossessiveClips !== undefined) validateEnglishPossessiveClips({ ...source, speechParts: script.speechParts }, script.englishPossessiveClips);
  if (source.perspective === 'player') {
    const { sample, sourceOnly: _sourceOnly, ...withoutSample } = script;
    assert.deepEqual(withoutSample, source, 'Player view cannot use edited or omniscient material');
    const expected = buildClips(source);
    const fields = (c: Clip) => ({ id: c.id, sourceSeq: c.sourceSeq, type: c.type, speaker: c.speaker, text: c.text, seat: c.seat, voiceKey: c.voiceKey, visibility: c.visibility, day: c.day, phase: c.phase, chapter: c.chapter, part: c.part, parts: c.parts, spokenText: c.spokenText, audioFile: c.audioFile, data: Object.fromEntries(Object.entries(c.data).filter(([key]) => key !== 'sampleSection')) });
    let last = -1;
    for (const clip of clips) {
      const index = expected.findIndex((item) => item.id === clip.id);
      assert(index > last, 'Player clips must be unique and in authorized order');
      assert.deepEqual(fields(clip), fields(expected[index]), 'Player view clip differs from its authorized entry');
      last = index;
    }
    if (!sample) assert.equal(clips.length, expected.length, 'Complete player view must include every clip');
  }
  const entries = source.chapters.flatMap((c) => c.entries);
  const actionKey = (entry: Pick<Clip, 'sourceSeq' | 'data'>) => `${entry.sourceSeq}:${entry.data.presentationKey}`;
  const choices = clips.some((clip) => clip.seat !== undefined && clip.data.presentationOnly)
    ? new Map(completeHosting(source, source).chapters.flatMap((chapter) => chapter.entries
      .filter((entry) => entry.type === 'hosting.choice').map((entry) => [actionKey(entry), entry] as const)))
    : undefined;
  for (const clip of clips) {
    assert.equal(clip.spokenText, spokenText(clip.text, source.locale ?? 'zh-CN', script.englishPossessiveClips?.includes(clip.id) ?? false), 'Spoken text changed beyond pronunciation normalization');
    if (clip.seat === undefined) {
      assert(!clip.voiceKey.startsWith('seat-'), 'A character voice needs a recorded speech or action source');
      continue;
    }
    assert.equal(clip.voiceKey, `seat-${clip.seat}`);
    if (!clip.data.presentationOnly) {
      const original = entries.find((e) => e.sourceSeq === clip.sourceSeq && e.seat === clip.seat);
      assert(original, `Missing original player speech at ${clip.sourceSeq}`);
      assert.equal(clip.text, (script.speechParts?.[String(original.sourceSeq)] ?? splitSpeech(original.text, 230, source.locale ?? 'zh-CN'))[clip.part - 1], `Player words changed at ${clip.sourceSeq}`);
      continue;
    }
    assert.equal(clip.type, 'hosting.choice', 'Generated character dialogue is forbidden');
    const expected = choices?.get(actionKey(clip));
    assert(expected, 'This event cannot authorize generated character dialogue');
    assert.equal(clip.seat, expected.seat, 'Action narration assigned to the wrong actor');
    assert.equal(clip.text, expected.text, 'Action narration added unrecorded speech');
    assert.equal(clip.visibility, expected.visibility, 'Action narration changed the recorded audience');
    assert.equal(clip.data.provenance, expected.data.provenance, 'Action narration lost its source attribution');
    assert.equal(clip.data.target, expected.data.target, 'Action narration changed the recorded target');
    assert.equal(clip.data.firstSeat, expected.data.firstSeat, 'Action narration changed the first linked seat');
    assert.equal(clip.data.secondSeat, expected.data.secondSeat, 'Action narration changed the second linked seat');
    assert.equal(clip.data.replayThrough, expected.data.replayThrough, 'Action narration advanced past the recorded choice');
  }
}
