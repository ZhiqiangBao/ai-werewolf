import { gameText } from './locale';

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
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value)) return null;
  if (value.length > 20) {
    value = value.replace(/-(?:20\d{6}|\d{4})$/, '');
  }
  if (value.length > 20) {
    value = `${value.slice(0, 19)}…`;
  }
  return value;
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
