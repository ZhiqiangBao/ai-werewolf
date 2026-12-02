import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { encodingSettings } from './encoding';
import { fontFingerprint } from './fonts';

export const stillSceneRevision = 'decoded-stills-straight-rgba-v10-transparent-emblems';
export const captionRevision = 'shared-captions-v12-paired-rosters';

export type VideoLayout = 'legacy' | 'war-report';

export function resolveVideoLayout(explicit?: string | null, env: NodeJS.ProcessEnv = process.env): VideoLayout {
  const value = (explicit ?? env.VIDEO_LAYOUT ?? '').trim();
  if (!value || value === 'legacy') return 'legacy';
  if (value === 'war-report') return value;
  throw Error(`Unsupported video layout: ${value}`);
}

/** Bind resume and edition receipts to the actual code used by the installed pipeline. */
export async function visualFingerprints(layout: VideoLayout, locale: string) {
  const hashFiles = async (files: string[]) => {
    const hash = createHash('sha256');
    for (const file of files) {
      try { hash.update(file).update('\0').update(await readFile(new URL(file, import.meta.url))).update('\0'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
    return hash.digest('hex');
  };
  const fonts = [locale, ...['zh-CN', 'en', 'ja'].map(fontFingerprint)].join(':');
  const timeline = await hashFiles(['./timeline.ts', './captions.ts', './caption-breaks.ts', './printed-caption-words.ts', './english-captions.ts', './geometry.ts', './fonts.ts', './mentions.ts', '../../packages/protocol/src/mentions.ts']);
  const art = layout === 'war-report' ? ['role-tokens-v2.webp', 'skill-actions-v2.webp', 'skill-impacts-v2.webp', 'guard-impact-cels-v3.webp'].map(name => '../../apps/web/public/art/moon-village/' + name) : [];
  const render = await hashFiles([...art, './scene.ts', './render.ts', './vertical-scene.ts', './vertical-highlight.ts', './edited-video.ts', './video-effect.ts', './skill-effects.ts', './skill-effects-core.ts', './palette.ts', './transitions.ts', './replay.ts', './rule-strip.ts', './rule-cards.ts', './speaker.ts', './video-locale.ts', './video-perspective.ts', './render-wave.ts', './avatar-theme.ts', './paint-emblem.ts', './emblem.ts', '../../packages/protocol/src/emblem.ts', './death-overlay.ts', './death-glyphs.ts', './role-relics.ts', './video-chapters.ts', './mentions.ts', './vote-display.ts', './model-labels.ts', '../../packages/protocol/src/skill-effects.ts', '../../packages/protocol/src/mentions.ts', '../../packages/protocol/src/vote-display.ts', '../../packages/protocol/src/model-labels.ts', '../../packages/protocol/src/death-glyphs.ts', '../../packages/protocol/src/role-relics.ts', '../../packages/protocol/src/video-chapters.ts', '../../packages/protocol/src/locale.ts']);
  return { layout, fonts, timeline, render, captionRevision, stillSceneRevision };
}

const options = {
  profile: ['--encoding-profile', 'VIDEO_ENCODING_PROFILE'],
  videoKbps: ['--video-kbps', 'VIDEO_BITRATE_KBPS'],
  maxVideoKbps: ['--max-video-kbps', 'VIDEO_MAXRATE_KBPS'],
  maxTotalKbps: ['--max-total-kbps', 'VIDEO_MAX_TOTAL_KBPS'],
  audioKbps: ['--audio-kbps', 'VIDEO_AUDIO_KBPS'],
  bufferKbits: ['--buffer-kbits', 'VIDEO_BUFFER_KBITS'],
  quality: ['--video-quality', 'VIDEO_QUALITY'],
} as const;
export type RateRequest = Partial<Record<keyof typeof options, string | number>>;

/** Only store requested limits. Resolved historical encoder defaults are not user preferences. */
function requestEnvironment(request: RateRequest): NodeJS.ProcessEnv {
  if (!request || typeof request !== 'object' || Array.isArray(request)) throw Error('encoding must be an object');
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(request)) {
    if (!Object.hasOwn(options, name)) throw Error(`Unknown encoding option: ${name}`);
    if ((typeof value !== 'number' && typeof value !== 'string') || !String(value).trim()) throw Error(`Invalid encoding option: ${name}`);
    env[options[name as keyof typeof options][1]] = String(value);
  }
  return env;
}
export function rateEnvironment(request: RateRequest): NodeJS.ProcessEnv {
  const env = requestEnvironment(request);
  encodingSettings({ ...process.env, ...env });
  return env;
}

/** Explicit environment wins over the project request without changing either. */
export async function readProjectEncodingEnvironment(dir: string, explicit: NodeJS.ProcessEnv = process.env): Promise<NodeJS.ProcessEnv> {
  let request: RateRequest = {};
  try { request = JSON.parse(await readFile(join(dir, 'encoding-request.json'), 'utf8')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const env = { ...requestEnvironment(request), ...explicit };
  encodingSettings(env);
  return env;
}

export async function projectRateRequest(dir: string, args: Map<string, string>, resume: boolean) {
  const file = join(dir, 'encoding-request.json');
  let request: RateRequest = {};
  if (resume) {
    try { request = JSON.parse(await readFile(file, 'utf8')); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  for (const name of Object.keys(options) as (keyof typeof options)[]) {
    const [flag, variable] = options[name];
    const value = args.get(flag) ?? process.env[variable] ?? request[name];
    if (value !== undefined) request[name] = value;
  }
  const env = rateEnvironment(request);
  const tmp = file + '.' + randomUUID() + '.tmp';
  await writeFile(tmp, JSON.stringify(request, null, 2));
  await rename(tmp, file);
  return env;
}
