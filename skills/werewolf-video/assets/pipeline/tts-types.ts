export interface VoiceControl { ttsText: string; enableSsml: boolean }
export interface VoiceProfile { locale?: string; languageHints?: readonly string[]; voice: string; label: string; rate: number; instruction: string; volume?: number; seed?: number; voiceKind?: 'clone' | 'design'; voiceControl?: VoiceControl }
export interface Word { text: string; begin_time: number; end_time: number; begin_index?: number; end_index?: number }
export interface AudioMeta {
  cacheKey: string; provider?: string; model: string; voice: string; text: string;
  sentences: { index: number; text: string; words: Word[] }[];
  alignment?: { method: 'provider' | 'forced-alignment' | 'external-transcript'; engine: string };
  voiceControl?: VoiceControl;
  request?: { endpoint: string; input: Record<string, unknown> };
  providerMetadata?: Record<string, unknown>[];
  requestId?: string; bytes: number;
}
/** Adapters return measured audio and real timestamps, and persist WAV plus its .json sidecar. */
export type SpeechSynthesizer = (text: string, profile: VoiceProfile, model: string, output: string) => Promise<AudioMeta>;
