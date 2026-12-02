import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { projectQwenTokenPlanKey } from './project-models';
import type { VoiceProfile, AudioMeta } from './tts-types';
import { preserveAudio, reuseAudio } from './audio-cache';
import { filterVoiceControlWords, validateVoiceControl } from './voice-controls';
export type { VoiceProfile, Word, AudioMeta } from './tts-types';

// The user authorized Token Plan. Never silently switch to a pay-as-you-go key.
const ENDPOINT = 'https://token-plan.maas.qianwenaiapi.com/api/v1/services/audio/tts/SpeechSynthesizer';
export function qwenRequestInput(text: string, profile: VoiceProfile, model: string) {
  const seed = profile.seed ?? 31415;
  if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647) throw Error('Invalid Qwen synthesis seed');
  if (profile.voiceControl) validateVoiceControl(text, profile.voiceControl, model, profile);
  return { text: profile.voiceControl?.ttsText ?? text, voice: profile.voice, format: 'wav', sample_rate: 24000, rate: profile.rate,
    ...(profile.volume === undefined ? {} : { volume: profile.volume }),
    ...(profile.instruction.trim() ? { instruction: profile.instruction } : {}), language_hints: profile.languageHints ?? [profile.locale?.split('-')[0] ?? 'zh'], word_timestamp_enabled: true, seed,
    ...(profile.voiceControl?.enableSsml ? { enable_ssml: true } : {}) };
}
export function qwenCacheKey(endpoint: string, model: string, input: unknown): string {
  return createHash('sha256').update(JSON.stringify({ endpoint, model, input })).digest('hex');
}
/** Validate spoken tokens only: a provider may assign controls zero or missing duration. */
function validateControlledWordTimes(sentences: AudioMeta['sentences'], control: NonNullable<VoiceProfile['voiceControl']>) {
  if (!Array.isArray(sentences) || !sentences.length || sentences.some(s => !Number.isInteger(s.index) || !Array.isArray(s.words) || s.words.some(w => !w || typeof w.text !== 'string'))) throw Error('Invalid provider word metadata for voice control');
  const words = filterVoiceControlWords(sentences.flatMap(s => s.words), control);
  if (!words.length || words.some((w, i) => !Number.isFinite(w.begin_time) || !Number.isFinite(w.end_time) || w.begin_time < 0 || w.end_time <= w.begin_time || (i > 0 && (w.begin_time < words[i - 1].begin_time || w.end_time < words[i - 1].end_time)))) throw Error('Invalid provider word metadata for voice control');
}
export async function synthesizeQwen(text: string, profile: VoiceProfile, model: string, output: string, options?: { signal?: AbortSignal; endpoint?: string; apiKey?: string; force?: boolean; cacheOnly?: boolean }): Promise<AudioMeta> {
  options?.signal?.throwIfAborted();
  const configuredEndpoint = process.env.VIDEO_TTS_ENDPOINT?.trim() || undefined;
  const configuredKeyEnv = process.env.VIDEO_TTS_API_KEY_ENV?.trim() || undefined;
  const configuredKey = process.env.VIDEO_TTS_API_KEY || (configuredKeyEnv ? process.env[configuredKeyEnv] : undefined);
  const explicit = options?.endpoint !== undefined || options?.apiKey !== undefined || configuredEndpoint !== undefined;
  const endpoint = options?.endpoint ?? configuredEndpoint ?? ENDPOINT;
  if (explicit) {
    const url = new URL(endpoint);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw Error('Invalid explicit Qwen TTS endpoint');
  }
  const input = qwenRequestInput(text, profile, model);
  const cacheKey = qwenCacheKey(endpoint, model, input);
  const matches = (meta: AudioMeta) => {
    if (meta.text !== text || !isDeepStrictEqual(meta.voiceControl, profile.voiceControl)) return false;
    if (!profile.voiceControl) return true;
    if (meta.request?.endpoint !== endpoint || !isDeepStrictEqual(meta.request.input, input) || !Array.isArray(meta.providerMetadata)) return false;
    try { validateControlledWordTimes(meta.sentences, profile.voiceControl); return true; } catch { return false; }
  };
  if (!options?.force) {
    try {
      const meta = JSON.parse(await readFile(output + '.json', 'utf8')) as AudioMeta;
      const bytes = await readFile(output);
      options?.signal?.throwIfAborted();
      if (meta.cacheKey === cacheKey && matches(meta) && bytes.length === meta.bytes && bytes.subarray(0, 4).toString() === 'RIFF') return meta;
    } catch { options?.signal?.throwIfAborted(); /* Missing/incomplete cache: regenerate this clip only. */ }
    // Preserve a superseded request before a cache-directory hit can replace it.
    await preserveAudio(output);
    const reused = await reuseAudio(cacheKey, output, matches);
    options?.signal?.throwIfAborted();
    if (reused) { await unlink(output + '.alignment.json').catch(error => { if (error.code !== 'ENOENT') throw error; }); return reused; }
  }
  if (options?.cacheOnly) throw Error('Qwen TTS cache miss');
  if (explicit && !(options?.apiKey ?? configuredKey)) throw Error('Explicit Qwen TTS endpoint and key are required');
  const apiKey = explicit ? options?.apiKey ?? configuredKey : process.env.WEREWOLF_TTS_API_KEY || projectQwenTokenPlanKey();
  if (explicit ? !apiKey : !apiKey?.startsWith('sk-sp-')) throw Error('Qwen TTS key is unavailable');
  const response = await fetch(endpoint, { method: 'POST', ...(explicit ? { redirect: 'error' as const } : {}),
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'X-DashScope-SSE': 'enable' },
    body: JSON.stringify({ model, input }), signal: options?.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(240000)]) : AbortSignal.timeout(240000) });
  if (!response.ok) {
    let code = 'HTTP error';
    if (!explicit) try { const body = await response.json() as Record<string, unknown>; code = String(body.code ?? body.message ?? code).slice(0, 150); } catch { /* Do not print raw HTTP bodies or credentials. */ }
    throw Error(`Qwen TTS ${response.status}: ${code}`);
  }
  const contentType = response.headers.get('content-type') ?? '';
  let audio: Buffer | undefined; let audioUrl: string | undefined; let requestId: string | undefined; let stopped = false;
  const sentences = new Map<number, AudioMeta['sentences'][number]>();
  const providerMetadata: NonNullable<AudioMeta['providerMetadata']> = [];
  const audioChunks: Buffer[] = [];
  function accept(event: any) {
    if (event.code) throw Error(`Qwen TTS: ${String(event.code).slice(0, 100)}`);
    requestId = event.request_id ?? requestId;
    const o = event.output ?? {};
    if (profile.voiceControl) {
      const { audio: _media, ...outputMetadata } = o;
      providerMetadata.push({ ...event, output: outputMetadata });
    }
    if (o.finish_reason === 'stop') stopped = true;
    if (o.audio?.url) audioUrl = o.audio.url;
    if (o.audio?.data) audioChunks.push(Buffer.from(o.audio.data, 'base64'));
    if (o.sentence) {
      const s = o.sentence, previous = sentences.get(s.index);
      sentences.set(s.index, { index: s.index, text: o.original_text ?? previous?.text ?? '',
        words: s.words?.length ? s.words : previous?.words ?? [] });
    }
  }
  if (contentType.includes('event-stream')) {
    const decoder = new TextDecoder(); let pending = '';
    function acceptBlock(block: string) {
      const payload = block.split(/\r?\n/).filter((line) => !/^(event|id|retry):|^:/.test(line))
        .map((line) => line.startsWith('data:') ? line.slice(5).trimStart() : line).join('\n').trim();
      if (payload && payload !== '[DONE]') accept(JSON.parse(payload));
    }
    for await (const chunk of response.body!) {
      pending += decoder.decode(chunk, { stream: true });
      let boundary: RegExpExecArray | null;
      while ((boundary = /\r?\n\r?\n/.exec(pending))) {
        const block = pending.slice(0, boundary.index); pending = pending.slice(boundary.index + boundary[0].length);
        acceptBlock(block);
      }
    }
    if (pending.trim()) acceptBlock(pending);
    if (!stopped) throw Error('Qwen TTS stream ended without completion');
  } else if (contentType.includes('json')) accept(await response.json());
  else audio = Buffer.from(await response.arrayBuffer());
  if (audioUrl) {
    // Fetch generated media without forwarding the API key to the storage host.
    const url = new URL(audioUrl);
    if (!['http:', 'https:'].includes(url.protocol)) throw Error('Unsupported audio URL');
    const download = await fetch(url, { signal: options?.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000) });
    if (!download.ok) throw Error(`Generated audio download HTTP ${download.status}`);
    audio = Buffer.from(await download.arrayBuffer());
  }
  audio ??= Buffer.concat(audioChunks);
  if (audio.length < 1000 || audio.subarray(0, 4).toString() !== 'RIFF') throw Error('Qwen TTS did not return a complete WAV');
  const wordSentences = [...sentences.values()];
  if (profile.voiceControl) validateControlledWordTimes(wordSentences, profile.voiceControl);
  const meta: AudioMeta = { cacheKey, model, voice: profile.voice, text, sentences: wordSentences, requestId, bytes: audio.length,
    ...(profile.voiceControl ? { voiceControl: profile.voiceControl, request: { endpoint, input }, providerMetadata } : {}) };
  options?.signal?.throwIfAborted();
  await mkdir(dirname(output), { recursive: true });
  await preserveAudio(output);
  options?.signal?.throwIfAborted();
  await writeFile(output + '.partial', audio);
  options?.signal?.throwIfAborted();
  await rename(output + '.partial', output);
  options?.signal?.throwIfAborted();
  await writeFile(output + '.json', JSON.stringify(meta, null, 2));
  await unlink(output + '.alignment.json').catch(error => { if (error.code !== 'ENOENT') throw error; });
  options?.signal?.throwIfAborted();
  return meta;
}
