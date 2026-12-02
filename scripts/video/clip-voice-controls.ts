import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { validateVoiceControl } from '../../packages/session/src/speech/voice-controls';
import { clipVoiceProfile, type Clip, type Script, type VoiceCatalog } from './project';
import type { VoiceControl } from '../../packages/session/src/speech/types';

/** Apply only explicitly authored clip controls; source and displayed text are never changed. */
export async function loadClipVoiceControls(directory: string, clips: Clip[], source: Script, voices: VoiceCatalog): Promise<Clip[]> {
  const file = join(directory, 'voice-controls.json');
  const manuscript = existsSync(file) ? JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')) as { format: string; version: number; clips: Record<string, VoiceControl> } : undefined;
  if (manuscript && (manuscript.format !== 'werewolf-voice-controls' || manuscript.version !== 1 || !manuscript.clips || typeof manuscript.clips !== 'object' || Array.isArray(manuscript.clips) || Object.keys(manuscript).some(k => !['format', 'version', 'clips'].includes(k)))) throw Error('Invalid voice-controls.json');
  const entries = manuscript?.clips ?? {};
  for (const id of Object.keys(entries)) if (!clips.some(c => c.id === id)) throw Error(`Unknown voice control clip: ${id}`);
  return clips.map(clip => {
    const { voiceControl: _old, ...clean } = clip;
    if (!Object.hasOwn(entries, clip.id)) return clean;
    const control = entries[clip.id];
    const annotated = { ...clean, voiceControl: control };
    validateVoiceControl(clip.spokenText, control, voices.model, clipVoiceProfile(voices, annotated, source.locale ?? 'zh-CN'));
    return annotated;
  });
}

export async function assertCurrentClipVoiceControls(directory: string, clips: Clip[], source: Script, voices?: VoiceCatalog) {
  if (!existsSync(join(directory, 'voice-controls.json')) && !clips.some(c => c.voiceControl)) return;
  const catalog = voices ?? JSON.parse(await readFile(join(directory, 'voices.json'), 'utf8')) as VoiceCatalog;
  const current = await loadClipVoiceControls(directory, clips, source, catalog);
  for (let i = 0; i < clips.length; i++) assert.deepEqual(clips[i].voiceControl, current[i].voiceControl, `Voice control changed for ${clips[i].id}; rerun synthesis`);
}

export function assertAudioVoiceControl(clip: Clip, meta: { voiceControl?: VoiceControl }) {
  assert.deepEqual(meta.voiceControl, clip.voiceControl, `Audio voice control differs for ${clip.id}; rerun synthesis`);
}
