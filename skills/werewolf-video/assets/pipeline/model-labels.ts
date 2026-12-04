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

/** 保留接口实际使用的名称，包括大小写、路由前缀和版本后缀。 */
export function modelName(raw: string | null | undefined): string | null {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name || /:\/\/|\bsk-[\w-]{6,}|\bbearer\s+\S|[\r\n]/i.test(name)) return null;
  return name;
}

export function seatModelName(seat: SeatModelSource): string | null {
  if (seat.controller !== 'ai' || seat.adapter === 'mock') return null;
  return modelName(seat.model ?? seat.modelLabel);
}

// 兼容旧版外部客户端使用的导出名。
export const formatModelShortName = modelName;
export function authorizedSeatModelLabel(seat: SeatModelSource, authorized: boolean): string | null {
  return authorized ? seatModelName(seat) : null;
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
      const label = seatModelName(s);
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
