import { gameText } from '../../packages/protocol/src/locale';

export interface SeatModelSource {
  controller?: string | null;
  adapter?: string | null;
  model?: string | null;
  modelLabel?: string | null;
}

export type ModelRosterKind = 'same-model' | 'multi-model' | 'mixed-control' | 'unlabeled';

export interface ModelRosterSummary {
  kind: ModelRosterKind;
  models: string[];
  sharedModel: string | null;
  hasHuman: boolean;
  aiCount: number;
}

const ROUTE_PREFIXES = /^(?:openai|anthropic|dashscope|openrouter|deepseek|google|qwen|volcengine|moonshot|minimax|zhipu|bailian|bedrock|azure|vertex)\//i;
// Only explicitly reviewed identifiers can be published. A provider prefix alone
// does not establish that an arbitrary deployment alias is a public model name.
const PUBLIC_MODELS = new Set([
  'gpt-6', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.2-astra', 'claude-opus-4-6',
  'deepseek-r1', 'deepseek-v4', 'deepseek-v4-flash', 'deepseek-v4-flash-0731', 'deepseek-v4-flash-vision-exp',
  'deepseek-v4-pro', 'deepseek-v4-pro-0813', 'deepseek-v4.1-flash-1017',
  'glm-5', 'glm-5.1', 'glm-5.2', 'glm-5.3', 'glm-5.3-flash', 'kimi-k2', 'kimi-k3',
  'mimo-v2', 'mimo-v2.6-flash', 'mimo-v2.6-pro', 'mimo-v2.6-pro-ultraspeed',
  'qwen3', 'qwen3.7-plus', 'qwen3.8-flash', 'qwen3.8-max', 'qwen3.8-max-preview', 'qwen4', 'qwen4-max-preview',
]);
const FORBIDDEN_PATTERNS = [
  /:\/\//i,
  /\s/,
  /[{}"'[\]?&=;\\]/,
  /\bsk-[A-Za-z0-9_-]{6,}/i,
  /\b(?:bearer|api[_-]?key|secret|password|token)\b/i,
  /^[A-Za-z]:[/\\]/,
  /\.json\b/i,
  /\b(?:qwen-audio|cosyvoice|sambert|paraformer|sensevoice|whisper|tts|asr)\b/i,
];

/**
 * 将原始模型标识规范化为安全的展示简称；拦截 URL、密钥、路径、配置对象与语音/识别模型。
 */
export function formatModelShortName(rawModel: string | null | undefined): string | null {
  if (typeof rawModel !== 'string') return null;
  let value = rawModel.trim();
  if (!value) return null;
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.test(value)) return null;
  }
  value = value.replace(ROUTE_PREFIXES, '').trim();
  if (!value || value.includes('/')) return null;
  const canonical = value.toLowerCase();
  return PUBLIC_MODELS.has(canonical) ? canonical : null;
}

/**
 * 仅在获准公开且席位为非模拟的真实 AI 时返回受控模型简称；其余一律返回 null。
 */
export function authorizedSeatModelLabel(input: SeatModelSource, authorized: boolean): string | null {
  if (!authorized) return null;
  if (input.controller !== 'ai') return null;
  if (input.adapter === 'mock' || input.adapter === 'external') return null;
  if (typeof input.modelLabel === 'string' && input.modelLabel.trim()) {
    return formatModelShortName(input.modelLabel);
  }
  return formatModelShortName(input.model);
}

/**
 * 在不暴露未授权模型名时返回已知席位控制类型标签。
 */
export function seatControlLabel(controller?: string | null, adapter?: string | null, locale?: string): string {
  if (controller === 'human') return gameText(locale, '真人');
  if (adapter === 'mock') return gameText(locale, '模拟玩家');
  if (adapter === 'external') return gameText(locale, '外部接入');
  if (controller === 'ai') return gameText(locale, 'AI');
  return gameText(locale, '未知');
}

/**
 * 统一汇总席位模型阵容，供开场白、封面/简介与同模型校验共用。
 */
export function summarizeModelRoster(seats: readonly { controller?: string | null; adapter?: string | null; modelLabel?: string | null; model?: string | null }[]): ModelRosterSummary {
  let hasHuman = false;
  let aiCount = 0;
  const models: string[] = [];
  let allAiHaveKnownModel = seats.length > 0;

  for (const s of seats) {
    if (s.controller === 'human') {
      hasHuman = true;
      allAiHaveKnownModel = false;
      continue;
    }
    if (s.controller === 'ai') {
      aiCount++;
      const label = authorizedSeatModelLabel(s, true);
      if (!label) {
        allAiHaveKnownModel = false;
      } else if (!models.includes(label)) {
        models.push(label);
      }
    } else {
      allAiHaveKnownModel = false;
    }
  }

  if (hasHuman) {
    return { kind: 'mixed-control', models, sharedModel: null, hasHuman, aiCount };
  }
  if (allAiHaveKnownModel && models.length === 1) {
    return { kind: 'same-model', models, sharedModel: models[0], hasHuman, aiCount };
  }
  if (models.length >= 2) {
    return { kind: 'multi-model', models, sharedModel: null, hasHuman, aiCount };
  }
  return { kind: 'unlabeled', models, sharedModel: null, hasHuman, aiCount };
}
