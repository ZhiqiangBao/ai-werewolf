import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadScript, loadVoices, buildClips, clipVoiceProfile, projectDir, type Script, type VoiceCatalog } from './project';
import { synthesizeSpeech } from './tts';
import { editScript } from './editorial';
import { assertPlayerSources } from './integrity';
import { inspectMaterials } from './materials';
import assert from 'node:assert/strict';
import { preparePlayerAudio } from './player-audio-provenance';
import { environmentForVoiceCatalog } from './tts-config';
import { synthesizeQwen } from './qwen';
import { reuseMasterAudio, useMasterVoices } from './master-audio';
import { loadClipVoiceControls } from './clip-voice-controls';

const prepared = process.argv.includes('--prepared-clips');
const voiceKeysArg = process.argv.find((arg) => arg.startsWith('--voice-keys='));
const clipsArg = process.argv.find((arg) => arg.startsWith('--clips='));
const selectedVoiceKeys = voiceKeysArg
  ? voiceKeysArg.slice('--voice-keys='.length).split(',').map((value) => value.trim()).filter(Boolean)
  : undefined;
const selectedClipIds = clipsArg
  ? clipsArg.slice('--clips='.length).split(',').map((value) => value.trim()).filter(Boolean)
  : undefined;
if (selectedVoiceKeys && !selectedVoiceKeys.length) throw Error('--voice-keys requires at least one voice key');
if (selectedClipIds && !selectedClipIds.length) throw Error('--clips requires at least one clip ID');
const source: Script = prepared ? JSON.parse(await readFile(`${projectDir}/source.json`, 'utf8')) : await loadScript();
if (prepared && (process.env.VIDEO_PLAYER_SEAT || source.perspective === 'player')) {
  assert.equal(source.perspective, 'player', 'Mixed player and god view artifacts');
  assert.deepEqual(source, await loadScript(), 'Prepared player source does not match the authorized export');
}
const sourceOnly = process.env.VIDEO_SOURCE_ONLY === '1';
const script: Script = prepared ? JSON.parse(await readFile(`${projectDir}/script.json`, 'utf8')) : await editScript(source, sourceOnly ? { sourceOnly: true } : undefined);
if (prepared && source.perspective === 'god') assert.equal(Boolean((script as Script & { sourceOnly?: boolean }).sourceOnly), sourceOnly, 'Prepared script does not match VIDEO_SOURCE_ONLY mode');
let voices: VoiceCatalog = prepared ? JSON.parse(await readFile(`${projectDir}/voices.json`, 'utf8')) : await loadVoices();
if (source.perspective === 'player') voices = await useMasterVoices(source, voices);
const requestedModel = process.env.VIDEO_TTS_MODEL?.trim();
if (requestedModel && requestedModel !== voices.model) throw Error(`TTS model ${requestedModel} does not match voices.json model ${voices.model}`);
if (!process.env.VIDEO_TTS_PROVIDER || process.env.VIDEO_TTS_PROVIDER === 'qwen-token-plan') {
  // A saved Plus cast must never inherit a previous Flash run's paid endpoint.
  Object.assign(process.env, environmentForVoiceCatalog(voices));
}
const clips = await loadClipVoiceControls(projectDir, prepared ? JSON.parse(await readFile(`${projectDir}/clips.json`, 'utf8')) as ReturnType<typeof buildClips> : buildClips(script), source, voices);
if (clips.some(clip => clip.voiceControl) && process.env.VIDEO_TTS_PROVIDER && process.env.VIDEO_TTS_PROVIDER !== 'qwen-token-plan') throw Error('Voice controls require the Qwen TTS provider');
const synthesisClips = clips.filter((clip) =>
  (!selectedVoiceKeys || selectedVoiceKeys.includes(clip.voiceKey)) &&
  (!selectedClipIds || selectedClipIds.includes(clip.id)));
if (selectedVoiceKeys) {
  const availableVoiceKeys = new Set(clips.map((clip) => clip.voiceKey));
  const unknownVoiceKeys = selectedVoiceKeys.filter((key) => !availableVoiceKeys.has(key));
  if (unknownVoiceKeys.length) throw Error(`Unknown voice key(s): ${unknownVoiceKeys.join(', ')}`);
  if (!synthesisClips.length) throw Error('No clips match --voice-keys');
}
if (selectedClipIds) {
  const availableClipIds = new Set(clips.map((clip) => clip.id));
  const unknownClipIds = selectedClipIds.filter((id) => !availableClipIds.has(id));
  if (unknownClipIds.length) throw Error(`Unknown clip ID(s): ${unknownClipIds.join(', ')}`);
  if (!synthesisClips.length) throw Error('No clips match --clips');
}
assertPlayerSources(source, script, clips);
if (!process.argv.includes('--plan-only')) {
  const materials = await inspectMaterials(source, voices);
  if (!materials.ready) throw Error(`制作材料尚未就绪，没有调用 TTS：\n${materials.issues.join('\n')}`);
}
await mkdir(projectDir, { recursive: true });
await writeFile(`${projectDir}/script.json`, JSON.stringify(script, null, 2));
await writeFile(`${projectDir}/source.json`, JSON.stringify(source, null, 2));
await writeFile(`${projectDir}/voices.json`, JSON.stringify(voices, null, 2));
await writeFile(`${projectDir}/clips.json`, JSON.stringify(clips, null, 2));
if (process.argv.includes('--plan-only')) {
  console.log(JSON.stringify({ roomId: script.roomId, clips: synthesisClips.length, totalClips: clips.length,
    ...(selectedVoiceKeys ? { voiceKeys: selectedVoiceKeys } : {}), ...(selectedClipIds ? { clipIds: selectedClipIds } : {}),
    characters: synthesisClips.reduce((s, c) => s + c.spokenText.length, 0),
    originalPlayerEntries: source.chapters.flatMap((c) => c.entries).filter((e) => e.seat !== undefined).length,
    hostingChoices: synthesisClips.filter((c) => c.type === 'hosting.choice').length, planOnly: true }));
  process.exit(0);
}
const recordPlayerAudio = await preparePlayerAudio(source, voices, clips);
await mkdir(`${projectDir}/audio`, { recursive: true });
const reused = await reuseMasterAudio(source, synthesisClips, recordPlayerAudio, clips, script, voices);
const damaged = synthesisClips.filter(clip => recordPlayerAudio?.invalid.has(clip.id));
if (damaged.length) throw Error(damaged.map(clip => recordPlayerAudio!.invalid.get(clip.id)).join('\n'));
for (const id of recordPlayerAudio?.reused ?? []) reused.add(id);
if (process.env.VIDEO_REUSE_ONLY === '1' && source.perspective === 'god' && (!process.env.VIDEO_TTS_PROVIDER || process.env.VIDEO_TTS_PROVIDER === 'qwen-token-plan')) {
  for (const clip of synthesisClips.filter(item => !reused.has(item.id))) {
    try {
      await synthesizeQwen(clip.spokenText, clipVoiceProfile(voices, clip, source.locale), voices.model, clip.audioFile, {cacheOnly:true});
      reused.add(clip.id);
    } catch (error) { if (!(error instanceof Error && error.message === 'Qwen TTS cache miss')) throw error; }
  }
}
const missingClips = synthesisClips.filter(clip => !reused.has(clip.id));
const reusedAudio = synthesisClips.length - missingClips.length;
if (process.env.VIDEO_REUSE_ONLY === '1' && missingClips.length) throw Error('Original audio unavailable for ' + missingClips.map(c => c.id).join(', '));
if ((!process.env.VIDEO_TTS_PROVIDER || process.env.VIDEO_TTS_PROVIDER === 'qwen-token-plan') && voices.characterVoiceDesign === 'portrait-v1') {
  const bindings = voices.modelVoiceBindings?.[voices.model] ?? (voices.model === 'qwen-audio-3.1-tts-flash' ? voices.flashVoiceBindings : undefined);
  const missing = [...new Set(missingClips.map(c => c.voiceKey))].filter(key => /^seat-\d+$/.test(key) && bindings?.[key] !== voices.profiles[key].voice);
  if (missing.length) throw Error(`Portrait voices are not enrolled: ${missing.join(', ')}; run video:voice-enroll --design for these seats first`);
}
let cursor = 0, complete = 0;
const fatal = (reason: string) => /401|403|429|key is unavailable|quota|insufficient|billing/i.test(reason);
const errors: { id: string; reason: string }[] = [];
console.log(JSON.stringify({ roomId: script.roomId, sourceEntries: script.chapters.reduce((s, c) => s + c.entries.length, 0), clips: synthesisClips.length, totalClips: clips.length, ...(selectedVoiceKeys ? { voiceKeys: selectedVoiceKeys } : {}), ...(selectedClipIds ? { clipIds: selectedClipIds } : {}), characters: synthesisClips.reduce((s, c) => s + c.spokenText.length, 0), model: voices.model }));
async function worker() {
  while (cursor < synthesisClips.length) {
    if (errors.some((e) => fatal(e.reason))) break;
    const clip = synthesisClips[cursor++];
    if (reused.has(clip.id)) { complete++; continue; }
    const profile = clipVoiceProfile(voices, clip, source.locale ?? 'zh-CN');
    let done = false;
    for (let attempt = 0; attempt < 3 && !done; attempt++) {
      try {
        const start = Date.now();
        const meta = await synthesizeSpeech(clip.spokenText, profile, voices.model, clip.audioFile);
        if (recordPlayerAudio) await recordPlayerAudio(clip, meta);
        complete++; done = true;
        console.log(JSON.stringify({ complete, total: synthesisClips.length, clip: clip.id, voice: clip.voiceKey, seconds: Math.round((Date.now() - start) / 1000), bytes: meta.bytes, words: meta.sentences.reduce((s, x) => s + x.words.length, 0) }));
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'Unknown synthesis error';
        console.log(JSON.stringify({ clip: clip.id, attempt: attempt + 1, error: reason }));
        if (attempt === 2 || fatal(reason)) { errors.push({ id: clip.id, reason }); break; }
        await new Promise((r) => setTimeout(r, (attempt + 1) * 3000));
      }
    }
    if (errors.some((e) => fatal(e.reason))) break;
  }
}
await Promise.all([worker(), worker(), worker()]);
await writeFile(`${projectDir}/synthesis-status.json`, JSON.stringify({ complete, total: synthesisClips.length, reusedAudio, ...(selectedVoiceKeys ? { voiceKeys: selectedVoiceKeys } : {}), ...(selectedClipIds ? { clipIds: selectedClipIds } : {}), errors }, null, 2));
if (errors.length) process.exitCode = 1;
