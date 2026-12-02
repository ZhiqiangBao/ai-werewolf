import { expect, it } from 'vitest';
import { qwenCacheKey } from '../src/speech/qwen';
import { environmentForTtsModel, environmentForVoiceCatalog, resolveTtsModelConfig, selectVoiceCatalogModel } from '../../../scripts/video/tts-config';
import { clipVoiceProfile } from '../../../scripts/video/project';

const legacy = 'qwen-audio-3.0-tts-plus', flash = 'qwen-audio-3.1-tts-flash', plus = 'qwen-audio-3.1-tts-plus';
const dashscope = 'https://maas.qianwenaiapi.com/api/v1/services/audio/tts/SpeechSynthesizer';
const cast = ['commentator', 'judge', 'seat-1'];
const profiles = Object.fromEntries(cast.map(key => [key, { voice: 'old-' + key, label: key, rate: 1, instruction: '' }]));

it('migrates each cast voice when switching between Flash, Plus and the legacy model', () => {
  const migrated = selectVoiceCatalogModel({ model: legacy, theme: 'gufeng', profiles }, flash);
  for (const [catalog, model, expected] of [
    [migrated, flash, ['longanlingxin_v3.1', 'longshu_v3.1', 'huozhuoshi_v3.1']],
    [selectVoiceCatalogModel(migrated, legacy), legacy, ['longanlingxin', 'qwen-audio-3.0-tts-plus-longshuojizhu', 'qwen-audio-3.0-tts-plus-longxinruixuan']],
  ] as const) {
    expect(catalog.model).toBe(model);
    expect(cast.map(key => catalog.profiles[key].voice)).toEqual(expected);
  }
  const upgraded = selectVoiceCatalogModel(migrated, plus);
  expect(environmentForVoiceCatalog(upgraded)).toEqual(environmentForTtsModel(plus));
  expect(upgraded.profiles['seat-1'].voice).toBe('xunanchuan_v3.1');
});

it.each([
  [legacy, '', 'WEREWOLF_TTS_API_KEY'], [flash, dashscope, 'DASHSCOPE_API_KEY'], [plus, dashscope, 'DASHSCOPE_API_KEY'],
])('selects the %s route even when the saved catalog points at the other endpoint', (model, endpoint, apiKeyEnv) => {
  const expected = { VIDEO_TTS_MODEL: model, VIDEO_TTS_ENDPOINT: endpoint, VIDEO_TTS_API_KEY_ENV: apiKeyEnv };
  expect(environmentForTtsModel(model)).toEqual(expected);
  const wrong = resolveTtsModelConfig(model === legacy ? flash : legacy);
  expect(environmentForVoiceCatalog({ model, profiles: {}, endpoint: wrong.endpoint, apiKeyEnv: wrong.apiKeyEnv })).toEqual(expected);
});
it('rejects an unknown route', () => {
  expect(() => resolveTtsModelConfig('unknown-tts-model')).toThrow('Unsupported TTS model');
});

it('binds cache identity to endpoint as well as model and request input', () => {
  const input = { text: 'hello', voice: 'voice', rate: 1 };
  expect(qwenCacheKey('https://token-plan.example/tts', 'model', input)).not.toBe(qwenCacheKey('https://dashscope.example/tts', 'model', input));
  expect(qwenCacheKey('https://token-plan.example/tts', 'model', input)).not.toBe(qwenCacheKey('https://token-plan.example/tts', 'other-model', input));
  expect(qwenCacheKey('https://token-plan.example/tts', 'model', input)).not.toBe(qwenCacheKey('https://token-plan.example/tts', 'model', { ...input, volume: 30 }));
});

it('applies a validated clip volume without changing the seat voice', () => {
  const voice = 'qwen-audio-3.1-tts-flash-vd-example';
  const clip = { id: '008-1', voiceKey: 'seat-1', data: {} };
  const withVolume = (volume: number) => clipVoiceProfile({
    model: flash, profiles: { 'seat-1': { voice, label: '1号', rate: 1, instruction: '' } }, clipVolumes: { [clip.id]: volume },
  }, clip);
  expect(withVolume(30)).toMatchObject({ voice, volume: 30 });
  expect(() => withVolume(101)).toThrow('Invalid clip synthesis volume');
});

it('rejects an unknown custom profile when its voice is incompatible with the selected model', () => {
  expect(() => selectVoiceCatalogModel({
    model: 'qwen-audio-3.0-tts-plus',
    theme: 'gufeng',
    profiles: { custom: { voice: 'old-voice', label: 'custom', rate: 1, instruction: '' } },
  }, 'qwen-audio-3.1-tts-flash')).toThrow('No compatible');
});
