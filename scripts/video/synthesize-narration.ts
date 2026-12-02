import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, realpath, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { synthesizeQwen, qwenRequestInput, type AudioMeta, type VoiceProfile } from '../../packages/session/src/speech/qwen';
import { projectQwenTokenPlanKey } from '../../packages/session/src/project-models';
import { transcribeAudio } from '../../packages/session/src/asr';
import { canonicalAsrAudio } from './review-audio';
import { saveAudioAlignment, effectiveAudioAlignment } from './audio-alignment';
import { reviewAudioContent } from './audio-content-review';
import { readPcm, wavHeader } from './audio';
import { inspectAudio } from './audio-inspection';
import { captionsFromWords } from './timeline';
import { masterProject } from './master-audio';
import type { Clip, Script } from './project';
import { filterVoiceControlWords, validateVoiceControl } from '../../packages/session/src/speech/voice-controls';
import { assertAudioVoiceControl, assertCurrentClipVoiceControls } from './clip-voice-controls';

const stemPath = (output: string, stem: string) => join(output, stem);
const sha = (s: Buffer | string) => createHash('sha256').update(s).digest('hex');
const endpoints = { 'token-plan': 'https://token-plan.maas.qianwenaiapi.com/api/v1/services/audio/tts/SpeechSynthesizer', dashscope: 'https://maas.qianwenaiapi.com/api/v1/services/audio/tts/SpeechSynthesizer' } as const;
const safeId = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z0-9_-]+$/.test(s);
type Delivery = { tag: string } | { segments: { text: string; tag?: string }[] };
type Narration = { kind: 'narration'; id: string; text: string; afterSourceSeq: number; delivery?: Delivery };
type Job = { sourceProject: string; outputDir: string; scripts: { id: string; scriptFile: string }[]; tts: { route: keyof typeof endpoints; model: string; voice: string; locale: string; rate: number; instruction: string; apiKeyEnv?: string; voiceKind?: 'clone' | 'design' }; asr?: { provider: 'qwen-token-plan'; enabled: true; aliasesFile?: string } };
type Deps = { synthesize?: typeof synthesizeQwen; transcribe?: typeof transcribeAudio; canonical?: typeof canonicalAsrAudio };
const tagPattern = /^[a-z]+(?: [a-z]+)*$/;
function requestText(item: Narration) {
  const prefix = (tag?: string) => { assert(tag === undefined || tagPattern.test(tag), 'Invalid delivery tag'); return tag ? `[${tag}]` : ''; };
  if (!item.delivery) return item.text;
  assert(typeof item.delivery === 'object' && !Array.isArray(item.delivery), 'Invalid delivery configuration');
  if ('tag' in item.delivery) return prefix(item.delivery.tag) + item.text;
  assert(Array.isArray(item.delivery.segments) && item.delivery.segments.length > 0, 'Invalid delivery segments');
  assert.equal(item.delivery.segments.map(s => s.text).join(''), item.text, 'Delivery segments must reproduce narration exactly');
  return item.delivery.segments.map(s => prefix(s.tag) + s.text).join('');
}
function cleanMeta(meta: AudioMeta, text: string): AudioMeta {
  const words = filterVoiceControlWords(meta.sentences.flatMap(s => s.words), meta.voiceControl);
  return { ...meta, text, sentences: [{ index: 0, text, words }] };
}
function onlyFields(value: unknown, fields: string[], message: string) {
  assert(value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(k => fields.includes(k)), message);
}
async function removeCandidate(output: string, path: string) {
  const directory = await realpath(output);
  try {
    const info = await lstat(path);
    assert(info.isFile() && !info.isSymbolicLink(), 'Unsafe candidate file');
    assert.equal(dirname(await realpath(path)), directory, 'Candidate outside output directory');
    await unlink(path);
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
}
function validate(job: Job) {
  onlyFields(job, ['sourceProject', 'outputDir', 'scripts', 'tts', 'asr'], 'Unknown job configuration field');
  assert(job && typeof job.sourceProject === 'string' && job.sourceProject && typeof job.outputDir === 'string' && job.outputDir, 'sourceProject and outputDir are required');
  assert(Array.isArray(job.scripts) && job.scripts.length > 0 && job.scripts.every(s => safeId(s.id) && typeof s.scriptFile === 'string' && s.scriptFile), 'scripts require unique IDs and scriptFile');
  for (const script of job.scripts) onlyFields(script, ['id', 'scriptFile'], 'Unknown script configuration field');
  assert.equal(new Set(job.scripts.map(s => s.id)).size, job.scripts.length, 'Duplicate script ID');
  const t = job.tts; assert(t && Object.keys(t).every(k => ['route', 'model', 'voice', 'locale', 'rate', 'instruction', 'apiKeyEnv', 'voiceKind'].includes(k)), 'Unknown TTS configuration field'); assert(t && Object.hasOwn(endpoints, t.route) && typeof t.model === 'string' && t.model && typeof t.voice === 'string' && t.voice && typeof t.locale === 'string' && t.locale && Number.isFinite(t.rate) && t.rate > 0 && typeof t.instruction === 'string' && (t.voiceKind === undefined || t.voiceKind === 'clone' || t.voiceKind === 'design'), 'Incomplete TTS configuration');
  const cloneModel = /^(qwen-audio-[0-9]+(?:\.[0-9]+)*-tts-plus)-/i.exec(t.voice)?.[1];
  assert(!cloneModel || t.model.toLowerCase() === cloneModel.toLowerCase(), 'Clone voice is incompatible with selected model');
  assert(t.apiKeyEnv === undefined || /^[A-Za-z_][A-Za-z0-9_]*$/.test(t.apiKeyEnv), 'Invalid apiKeyEnv');
  if (job.asr !== undefined) { onlyFields(job.asr, ['provider', 'enabled', 'aliasesFile'], 'Unknown ASR configuration field'); assert(job.asr.enabled === true && job.asr.provider === 'qwen-token-plan' && (job.asr.aliasesFile === undefined || typeof job.asr.aliasesFile === 'string'), 'Invalid ASR configuration'); }
}
async function existingCommentary(directory: string, source: Script, item: Narration, locale: string) {
  if (source.perspective !== 'god' || item.delivery || (source.locale ?? 'zh-CN') !== locale) return undefined;
  const clipFile = join(directory, 'clips.json'), scriptFile = join(directory, 'script.json');
  if (!existsSync(clipFile) || !existsSync(scriptFile)) return undefined;
  const script = JSON.parse(await readFile(scriptFile, 'utf8')) as { chapters?: { entries?: any[] }[] };
  const entries = script.chapters?.flatMap(chapter => chapter.entries ?? []).filter(entry => entry.sourceSeq === item.afterSourceSeq && entry.voiceKey === 'commentator' && entry.text === item.text) ?? [];
  if (entries.length !== 1) return undefined;
  const clips = JSON.parse(await readFile(clipFile, 'utf8')) as Clip[];
  await assertCurrentClipVoiceControls(directory, clips, source);
  const matches = clips.filter(clip => clip.sourceSeq === item.afterSourceSeq && clip.voiceKey === 'commentator' && clip.data?.presentationKey === entries[0].data.presentationKey && clip.text === item.text && clip.spokenText === item.text && clip.parts === 1);
  if (matches.length !== 1 || typeof matches[0].audioFile !== 'string') return undefined;
  const path = join(directory, 'audio', basename(matches[0].audioFile));
  if (!existsSync(path)) return undefined;
  if (!existsSync(`${path}.json`)) throw Error(`alignment-required: ${path} (missing metadata)`);
  try {
    const audio = await readFile(path), raw = JSON.parse(await readFile(`${path}.json`, 'utf8')) as AudioMeta;
    assert.equal(raw.text, item.text); assert.equal(raw.bytes, audio.length);
    assertAudioVoiceControl(matches[0], raw);
    const pcm = await readPcm(path); assert.equal(pcm.sampleRate, 24000);
    assert(!inspectAudio(pcm.samples, pcm.sampleRate).issues.length, 'Source waveform needs repair');
    const aligned = await effectiveAudioAlignment(path, raw, locale);
    captionsFromWords(aligned.meta, pcm.samples.length / pcm.sampleRate, locale);
    let lastBegin = 0, lastEnd = 0;
    for (const word of filterVoiceControlWords(aligned.meta.sentences.flatMap(sentence => sentence.words), aligned.meta.voiceControl)) {
      assert(Number.isFinite(word.begin_time) && Number.isFinite(word.end_time) && word.begin_time >= lastBegin && word.end_time >= lastEnd && word.end_time > word.begin_time && word.end_time <= pcm.samples.length * 1000 / pcm.sampleRate + 1, 'Invalid source word timing');
      lastBegin = word.begin_time; lastEnd = word.end_time;
    }
    return { audio, meta: aligned.meta, sourceAudioSha256: sha(audio), sourceMetadataSha256: sha(await readFile(`${path}.json`)), ...(aligned.summary ? { sourceAlignmentSha256: aligned.summary.sidecarSha256 } : {}) };
  } catch (error) { throw Error(`alignment-required: ${path}: ${error instanceof Error ? error.message : String(error)}`); }
}

export async function synthesizeNarration(jobFile: string, checkOnly = false, deps: Deps = {}) {
  const base = dirname(resolve(jobFile)), job = JSON.parse(await readFile(jobFile, 'utf8')) as Job; validate(job);
  const sourceDirectory = resolve(base, job.sourceProject);
  const sourceBytes = await readFile(join(sourceDirectory, 'source.json')), source = JSON.parse(sourceBytes.toString('utf8')) as Script, sourceSha256 = sha(sourceBytes);
  assert(typeof source.roomId === 'string' && source.roomId, 'Source roomId missing');
  const original = source.perspective === 'god' ? await masterProject(source) : undefined;
  const aliases = job.asr?.aliasesFile ? JSON.parse(await readFile(resolve(base, job.asr.aliasesFile), 'utf8')) : {};
  const reports: unknown[] = [];
  for (const script of job.scripts) {
    const selection = JSON.parse(await readFile(resolve(base, script.scriptFile), 'utf8')) as { roomId: string; sourceSha256: string; reviewed: boolean; items: (Narration | { kind: 'source' })[] };
    assert(selection.reviewed === true && selection.roomId === source.roomId && selection.sourceSha256 === sourceSha256 && Array.isArray(selection.items), 'Script must be reviewed and match source');
    assert(selection.items.every(i => i.kind === 'source' || i.kind === 'narration'), 'Unknown script item');
    const items = selection.items.filter((i): i is Narration => i.kind === 'narration');
    assert(new Set(items.map(i => i.id)).size === items.length, 'Duplicate narration ID');
    const output = resolve(base, job.outputDir, script.id), clips: unknown[] = [];
    for (const item of items) {
      assert(safeId(item.id) && typeof item.text === 'string' && item.text.trim() && Number.isInteger(item.afterSourceSeq) && item.afterSourceSeq >= 0, 'Invalid narration item');
      const requested = requestText(item), t = job.tts;
      const control = item.delivery ? { ttsText: requested, enableSsml: false } : undefined;
      // The version isolates older narration caches that did not retain the provider request.
      const identity = { endpoint: endpoints[t.route], model: t.model, voice: t.voice, locale: t.locale, rate: t.rate, instruction: t.instruction, requestText: requested, ...(control ? { controlsVersion: 1 } : {}) }, key = sha(JSON.stringify(identity));
      const baseProfile: VoiceProfile = { voice: t.voice, label: 'Narrator', locale: t.locale, rate: t.rate, instruction: t.instruction, ...(t.voiceKind ? { voiceKind: t.voiceKind } : {}), ...(control ? { voiceControl: control } : {}) };
      if (control) validateVoiceControl(item.text, control, t.model, baseProfile);
      const stem = `${item.id}-${key}`, file = join(output, `${stem}.wav`), metaFile = `${file}.json`;
      let meta: AudioMeta | undefined, audio: Buffer | undefined;
      try {
        audio = await readFile(file); meta = JSON.parse(await readFile(metaFile, 'utf8')); assert(meta && meta.text === item.text && meta.bytes === audio.length && (meta as any).narrationKey === key && (meta as any).audioSha256 === sha(audio));
        if (control) { assert.deepEqual(meta.voiceControl, control); assert(meta.request && Number.isInteger(meta.request.input.seed)); assert.equal(meta.request.endpoint, endpoints[t.route]); assert.deepEqual(meta.request.input, qwenRequestInput(item.text, { ...baseProfile, seed: meta.request.input.seed as number }, t.model)); }
        const pcm = await readPcm(file); assert(pcm.sampleRate === 24000 && !inspectAudio(pcm.samples, pcm.sampleRate).issues.length);
      } catch { meta = undefined; audio = undefined; }
      const invalidCache = !meta && (existsSync(file) || existsSync(metaFile));
      const commentaryProject = original?.unchangedEvents.has(item.afterSourceSeq) ? original.directory : sourceDirectory;
      const existing = await existingCommentary(commentaryProject, source, item, t.locale);
      const useOriginal = existing && (!meta || (meta as AudioMeta & {sourceMetadataSha256?:string}).sourceMetadataSha256 !== existing.sourceMetadataSha256 || !audio || sha(audio) !== existing.sourceAudioSha256);
      reports.push({ script: script.id, id: item.id, status: meta ? 'cached' : invalidCache ? 'invalid-cache' : existing ? 'reusable' : 'pending', characters: Array.from(item.text).length, credential: t.apiKeyEnv ? (process.env[t.apiKeyEnv] ? 'available' : 'missing') : t.route === 'dashscope' ? (process.env.DASHSCOPE_API_KEY ? 'available' : 'missing') : 'project-token-plan-key-or-environment-required', ...(job.asr ? { asr: existsSync(`${file}.alignment.json`) ? 'alignment-present' : 'pending' } : {}) });
      if (checkOnly) continue;
      if (useOriginal && existing) {
        await mkdir(output, { recursive: true });
        audio = existing.audio;
        meta = { ...existing.meta, narrationKey: key, audioSha256: sha(audio), requestText: requested, sourceAudioSha256: existing.sourceAudioSha256, sourceMetadataSha256: existing.sourceMetadataSha256, ...(existing.sourceAlignmentSha256 ? { sourceAlignmentSha256: existing.sourceAlignmentSha256 } : {}) } as AudioMeta;
        await writeFile(file, audio); await writeFile(metaFile, JSON.stringify(meta, null, 2));
      }
      if (!meta || !audio) {
        if (process.env.VIDEO_REUSE_ONLY === '1') throw Error('Original commentary unavailable for ' + item.id);
        await mkdir(output, { recursive: true });
        assert(!existsSync(file) && !existsSync(metaFile), `Invalid existing cache retained for manual review: ${item.id}`);
        const apiKey = t.apiKeyEnv ? process.env[t.apiKeyEnv] : t.route === 'dashscope' ? process.env.DASHSCOPE_API_KEY : projectQwenTokenPlanKey();
        if (!deps.synthesize && !apiKey) throw Error(`Missing API key for ${t.route}`);
        let success = false; const rejected: string[] = [];
        for (let attempt = 0; attempt < 3; attempt++) {
          const candidate = join(output, `${stem}-candidate-${attempt + 1}.wav`), profile: VoiceProfile = { ...baseProfile, seed: 31415 + attempt };
          const provider = await (deps.synthesize ?? synthesizeQwen)(item.text, profile, t.model, candidate, { endpoint: endpoints[t.route], apiKey: apiKey ?? 'test-key' });
          const pcm = await readPcm(candidate); assert.equal(pcm.sampleRate, 24000, 'Expected 24 kHz mono PCM WAV');
          if (inspectAudio(pcm.samples, pcm.sampleRate).issues.length) { rejected.push(candidate); await writeFile(`${stemPath(output, stem)}.needs-review.json`, JSON.stringify({ status: 'needs-review', reason: 'waveform', candidates: rejected.map(c => c.slice(output.length + 1)) }, null, 2)); continue; }
          const pcmBytes = Buffer.alloc(pcm.samples.length * 2); pcm.samples.forEach((sample, n) => pcmBytes.writeInt16LE(sample, n * 2));
          audio = Buffer.concat([wavHeader(pcm.samples.length, 24000), pcmBytes]);
          meta = { ...cleanMeta(provider, item.text), bytes: audio.length, narrationKey: key, audioSha256: sha(audio), requestText: requested } as AudioMeta;
          await writeFile(file, audio); await writeFile(`${file}.provider.json`, JSON.stringify(provider, null, 2)); await writeFile(metaFile, JSON.stringify(meta, null, 2)); await removeCandidate(output, candidate); await removeCandidate(output, `${candidate}.json`); success = true; break;
        }
        assert(success && audio && meta, `Waveform failed inspection after 3 attempts: ${item.id}`);
      }
      assert(meta && audio);
      if (job.asr) {
        const transcriptFile = `${file}.asr.json`, scratch = await mkdtemp(join(tmpdir(), 'narration-asr-'));
        let canonical: Buffer; try { canonical = await (deps.canonical ?? canonicalAsrAudio)(file, scratch); } finally { await rmdir(scratch); }
        let response: string;
        if (existsSync(transcriptFile)) { response = await readFile(transcriptFile, 'utf8'); const old = JSON.parse(response); assert(old.rawAudioSha256 === sha(audio) && old.audioSha256 === sha(canonical) && old.sourcePromptProvided === false, 'Stale ASR response'); }
        else { const result = await (deps.transcribe ?? transcribeAudio)(canonical, { provider: 'qwen-token-plan', locale: t.locale }); assert(result.provider === 'qwen-token-plan' && result.inputAudioSha256 === sha(canonical) && result.truncated !== true, 'Invalid ASR result'); response = JSON.stringify({ ...result, rawAudioSha256: sha(audio), audioSha256: sha(canonical), sourcePromptProvided: false, result: result.rawResult }, null, 2); await writeFile(transcriptFile, response); }
        const parsed = JSON.parse(response), text = parsed.text as string; assert(typeof text === 'string' && text.trim(), 'ASR returned no reliable transcript');
        const review = reviewAudioContent({ audio, sourceText: item.text, transcript: text, locale: t.locale, aliases: aliases[item.id] ?? [] });
        if (!review.matches) { const reviewFile = `${file}.needs-review.json`; await writeFile(reviewFile, JSON.stringify({ status: 'needs-review', sourceText: item.text, transcript: text, transcriptFile, audioSha256: sha(audio), transcriptSha256: sha(text) }, null, 2)); throw Error(`ASR needs-review: ${reviewFile}`); }
        if (!existsSync(`${file}.alignment.json`)) await saveAudioAlignment(file, response, t.locale, aliases[item.id] ?? []);
        else { const saved = JSON.parse(await readFile(`${file}.alignment.json`, 'utf8')); assert.deepEqual(saved.aliases, aliases[item.id] ?? [], 'Existing ASR aliases changed; retained alignment needs review'); assert.equal(saved.asrResponse, response, 'Existing alignment uses a different ASR response'); }
      }
      const aligned = await effectiveAudioAlignment(file, meta, t.locale), pcm = await readPcm(file);
      captionsFromWords(aligned.meta, pcm.samples.length / pcm.sampleRate, t.locale);
      clips.push({ id: item.id, text: item.text, audioFile: `${stem}.wav`, audioSha256: sha(audio), model: meta.model, voice: meta.voice, afterSourceSeq: item.afterSourceSeq });
    }
    if (!checkOnly) { await mkdir(output, { recursive: true }); await writeFile(join(output, 'narration-manifest.json'), JSON.stringify({ roomId: source.roomId, sourceSha256, clips }, null, 2)); }
  }
  return reports;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), arg = args.find(a => a.startsWith('--job='));
  if (!arg || args.filter(a => a.startsWith('--job=')).length !== 1 || args.some(a => a !== '--check-only' && a !== arg)) throw Error('Usage: node --import tsx scripts/video/synthesize-narration.ts --job=JSON [--check-only]');
  synthesizeNarration(arg.slice(6), process.argv.includes('--check-only')).then(result => console.log(JSON.stringify(result, null, 2))).catch(error => { console.error(error.message); process.exitCode = 1; });
}
