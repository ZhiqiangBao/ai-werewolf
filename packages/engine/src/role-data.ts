import type { Seat } from '@werewolf/protocol';
import type { GameState, PlayerState } from './types';
import type { AbilityInstance, GiftSkill } from './abilities';
import { getAbility } from './abilities';
import { canHunterShoot } from './roles/hunter';
import { getRole, hasRole } from './registry';

export interface RoleCheck { night: number; target: Seat; role: string }
export interface LearnedAbility {
  target: Seat; role: string; learnedNight: number; activeFromNight: number; active: boolean; abilityId: string;
}
/** 可由外部角色通过 declaration merging 扩展，扩展字段不在迁移中删除。 */
export interface RoleDataMap {
  cupid: Record<string, unknown>;
  admirer: Record<string, unknown>;
  time_wolf_queen: { log: { night: number; target: Seat | null }[] };
  crow: { log: { night: number; target: Seat | null }[] };
  villager: Record<string, unknown>;
  werewolf: Record<string, unknown>;
  hunter: Record<string, unknown>;
  wolf_king: Record<string, unknown>;
  blood_moon_apostle: { deferUsed: boolean };
  demon_hunter: { log: { night: number; target: Seat | null }[] };
  nightmare: { last: Seat | null; log: { night: number; target: Seat | null }[] };
  wolf_witch: { roleChecks: RoleCheck[] };
  pure_white_maiden: { roleChecks: RoleCheck[] };
  gargoyle: { knifeFromNight: number | null; roleChecks: RoleCheck[] };
  gravekeeper: { records: { day: number; target: Seat; alignment: 'good' | 'wolf' }[]; noExileDays?: number[] };
  wolf_beauty: { charmed: { night: number; target: Seat } | null; history: { night: number; target: Seat }[] };
  dream_catcher: { lastTarget: Seat | null; prevTarget: Seat | null; log: { night: number; target: Seat }[] };
  knight: { used: boolean; duel: { day: number; target: Seat; outcome: 'wolf' | 'good' } | null };
  white_wolf_king: Record<string, unknown>;
  miracle_merchant: { gift: { night: number; target: Seat; skill: GiftSkill } | null };
  witch: { antidote: boolean; poison: boolean };
  guard: { last: Seat | null; log: { night: number; target: Seat | null }[] };
  seer: { checks: { night: number; target: Seat; result: 'good' | 'wolf'; role?: string }[] };
  idiot: { flipped: boolean };
  mirror_maiden: { roleChecks: RoleCheck[] };
  awakened_wolf: { awakened: { learned: LearnedAbility | null; knifeFromNight: number | null }; roleChecks: RoleCheck[] };
}

export class UnsupportedRoleDataVersion extends Error {}
export interface RoleDataSchema {
  version: number;
  /** 每一步只补结构，不调用 setup、不产生事件、不重算旧事实。 */
  migrate(data: Record<string, unknown>, from: number, player: PlayerState, state: GameState): Record<string, unknown>;
  /** 校验迁移后或已是当前版本的数据，不能修改存档。 */
  validate?(player: PlayerState, state: GameState): void;
}
const schemas = new Map<string, RoleDataSchema>();
export function registerRoleDataSchema(role: string, schema: RoleDataSchema): void {
  if (schemas.has(role)) throw new Error(`角色数据重复注册：${role}`);
  schemas.set(role, schema);
}

export function roleData<K extends keyof RoleDataMap>(player: PlayerState, role: K): RoleDataMap[K] {
  if (player.role !== role) throw new Error(`座位 ${player.seat} 不是 ${role}`);
  return player.data as unknown as RoleDataMap[K];
}

const defaults: Record<string, () => Record<string, unknown>> = {
  time_wolf_queen: () => ({ log: [] }), crow: () => ({ log: [] }),
  witch: () => ({ antidote: true, poison: true }), guard: () => ({ last: null, log: [] }),
  seer: () => ({ checks: [] }), idiot: () => ({ flipped: false }), mirror_maiden: () => ({ roleChecks: [] }),
  awakened_wolf: () => ({ awakened: { learned: null, knifeFromNight: null }, roleChecks: [] }),
  miracle_merchant: () => ({ gift: null }),
  nightmare: () => ({ last: null, log: [] }),
  blood_moon_apostle: () => ({ deferUsed: false }), demon_hunter: () => ({ log: [] }),
  wolf_witch: () => ({ roleChecks: [] }), pure_white_maiden: () => ({ roleChecks: [] }),
  gargoyle: () => ({ knifeFromNight: null, roleChecks: [] }), gravekeeper: () => ({ records: [], noExileDays: [] }),
  dream_catcher: () => ({ lastTarget: null, prevTarget: null, log: [] }),
  wolf_beauty: () => ({ charmed: null, history: [] }), knight: () => ({ used: false, duel: null }),
};
function validRecord(value: unknown, key: 'night' | 'day', player: PlayerState, state: GameState): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return Number.isInteger(record[key]) && (record[key] as number) >= 1 &&
    Number.isInteger(record.target) && (record.target as number) >= 1 &&
    (record.target as number) <= state.players.length && record.target !== player.seat;
}

function validateConsecutiveTargets(player: PlayerState, state: GameState): void {
  const log = player.data.log;
  if (!Array.isArray(log) || !log.every((entry, index) => entry && Number.isInteger(entry.night) &&
      entry.night >= 1 && entry.night <= state.day &&
      (entry.target === null || validRecord(entry, 'night', player, state)) &&
      (index === 0 || (entry.night > log[index - 1].night &&
        !(entry.night === log[index - 1].night + 1 && entry.target !== null && entry.target === log[index - 1].target))))) {
    throw new UnsupportedRoleDataVersion(`不支持 ${player.role} 私有数据的结构`);
  }
}

function validateShadowChecks(player: PlayerState, state: GameState): void {
  const checks = player.data.roleChecks;
  if (!Array.isArray(checks) || !checks.every((entry, index) =>
    validRecord(entry, 'night', player, state) && entry.night <= state.day &&
    typeof entry.role === 'string' && hasRole(entry.role) &&
    (index === 0 || entry.night > checks[index - 1].night))) {
    throw new UnsupportedRoleDataVersion(`不支持 ${player.role} 私有数据的结构`);
  }
}

const validators: Record<string, NonNullable<RoleDataSchema['validate']>> = {
  time_wolf_queen: validateConsecutiveTargets,
  crow: validateConsecutiveTargets,
  blood_moon_apostle(player) {
    if (typeof player.data.deferUsed !== 'boolean') throw new UnsupportedRoleDataVersion(`不支持 ${player.role} 私有数据的结构`);
  },
  demon_hunter(player, state) {
    const { log } = player.data;
    if (!Array.isArray(log) || !log.every((entry) => entry && Number.isInteger(entry.night) &&
      entry.night >= 2 && entry.night <= state.day && (entry.target === null || validRecord(entry, 'night', player, state))) ||
      log.some((entry, index) => index > 0 && entry.night <= log[index - 1].night)) {
      throw new UnsupportedRoleDataVersion(`不支持 ${player.role} 私有数据的结构`);
    }
  },
  nightmare(player, state) {
    const { last, log } = player.data;
    const validTarget = (target: unknown) => target === null || (Number.isInteger(target) &&
      (target as number) >= 1 && (target as number) <= state.players.length);
    if (!validTarget(last) || !Array.isArray(log) || !log.every((entry) => entry &&
      Number.isInteger(entry.night) && entry.night >= 1 && entry.night <= state.day && validTarget(entry.target)) ||
      log.some((entry, index) => {
        const previous = log[index - 1];
        return previous && (entry.night <= previous.night ||
          (entry.night === previous.night + 1 && entry.target !== null && entry.target === previous.target));
      }) || (log.at(-1)?.target ?? null) !== last) {
      throw new UnsupportedRoleDataVersion(`不支持 ${player.role} 私有数据的结构`);
    }
  },
  wolf_witch: validateShadowChecks,
  pure_white_maiden: validateShadowChecks,
  gargoyle(player, state) {
    const { knifeFromNight, roleChecks } = player.data;
    const validNight = knifeFromNight === null || (Number.isInteger(knifeFromNight) &&
      (knifeFromNight as number) >= 1 && (knifeFromNight as number) <= state.day);
    if (!validNight || !Array.isArray(roleChecks) || !roleChecks.every((entry) =>
      validRecord(entry, 'night', player, state) && entry.night <= state.day &&
      (knifeFromNight === null || entry.night < (knifeFromNight as number)) &&
      typeof entry.role === 'string' && hasRole(entry.role)) ||
      new Set(roleChecks.map((entry) => entry.target)).size !== roleChecks.length ||
      new Set(roleChecks.map((entry) => entry.night)).size !== roleChecks.length) {
      throw new UnsupportedRoleDataVersion(`不支持 ${player.role} 私有数据的结构`);
    }
  },
  gravekeeper(player, state) {
    const { records, noExileDays } = player.data;
    if ((noExileDays !== undefined && (!Array.isArray(noExileDays) || !noExileDays.every((day) =>
      Number.isInteger(day) && day >= 1 && day < state.day) || new Set(noExileDays).size !== noExileDays.length)) ||
      !Array.isArray(records) || !records.every((entry) => validRecord(entry, 'day', player, state) &&
        entry.day < state.day && (entry.alignment === 'good' || entry.alignment === 'wolf')) ||
      new Set(records.map((entry) => entry.day)).size !== records.length ||
      new Set(records.map((entry) => entry.target)).size !== records.length ||
      records.some((entry) => Array.isArray(noExileDays) && noExileDays.includes(entry.day))) {
      throw new UnsupportedRoleDataVersion(`不支持 ${player.role} 私有数据的结构`);
    }
  },
  dream_catcher(player, state) {
    const { lastTarget, prevTarget, log } = player.data;
    const validTarget = (target: unknown) => target === null || (Number.isInteger(target) && (target as number) >= 1 &&
      (target as number) <= state.players.length && target !== player.seat);
    if (!validTarget(lastTarget) || !validTarget(prevTarget) || !Array.isArray(log) || !log.every((entry) => validRecord(entry, 'night', player, state))) {
      throw new UnsupportedRoleDataVersion(`不支持 ${player.role} 私有数据的结构`);
    }
  },
  knight(player, state) {
    const { used, duel } = player.data;
    const outcome = (duel as Record<string, unknown> | null)?.outcome;
    const valid = typeof used === 'boolean' && (used
      ? validRecord(duel, 'day', player, state) && (outcome === 'wolf' || outcome === 'good')
      : duel === null);
    if (!valid) throw new UnsupportedRoleDataVersion(`不支持 ${player.role} 私有数据的结构`);
  },
  wolf_beauty(player, state) {
    const { charmed, history } = player.data;
    const valid = (charmed === null || validRecord(charmed, 'night', player, state)) &&
      Array.isArray(history) && history.every((entry) => validRecord(entry, 'night', player, state));
    if (!valid) throw new UnsupportedRoleDataVersion(`不支持 ${player.role} 私有数据的结构`);
  },
};

for (const role of ['cupid', 'admirer', 'villager', 'werewolf', 'hunter', 'wolf_king', 'white_wolf_king', ...Object.keys(defaults)]) {
  registerRoleDataSchema(role, {
    version: 1,
    validate: validators[role],
    migrate(data, from, player, game) {
      if (from !== 0) throw new Error(`没有 ${role} 数据版本 ${from} 的迁移`);
      const result = { ...(defaults[role]?.() ?? {}), ...data };
      if (role === 'dream_catcher' && !Object.hasOwn(data, 'prevTarget') && Array.isArray(result.log)) {
        const previous = result.log.findLast((entry: { night?: unknown }) => entry?.night === game.day - 1);
        result.prevTarget = previous?.target ?? null;
      }
      if (role === 'awakened_wolf') {
        const awakened = result.awakened as { learned: (LearnedAbility & { skill?: Record<string, unknown> }) | null; knifeFromNight: number | null };
        const learned = awakened.learned;
        if (learned?.skill) {
          const { kind, ...state } = learned.skill;
          const abilityId = `mimic:${player.seat}`;
          const definition = String(kind);
          if (definition === 'mirror') { state.checks = structuredClone(result.roleChecks); result.roleChecks = []; }
          if (definition === 'hunter') state.spent = learned.active && game.deaths.some((death) =>
            death.seat === player.seat && death.hooked && canHunterShoot(game.rules, death));
          const instance: AbilityInstance = { id: abilityId, definition, version: 1, state,
            active: learned.active, activeFromNight: learned.activeFromNight, activateAfterNight: learned.learnedNight, source: 'awakened_mimic' };
          player.abilities = [...(player.abilities ?? []), instance];
          const { skill: _legacySkill, ...facts } = learned;
          result.awakened = { ...awakened, learned: { ...facts, abilityId } };
        }
      }
      return result;
    },
  });
}

/** 跨角色与议程的赤月状态只校验已保存的事实，不重建或补写历史。 */
function validateBloodMoonState(state: GameState): void {
  const { sealedGodsNight, deferredExile } = state;
  const apostles = state.players.filter((player) => player.role === 'blood_moon_apostle');
  if (apostles.some((player) => roleData(player, 'blood_moon_apostle').deferUsed &&
      (!player.revealed || player.revealedAs !== 'blood_moon_apostle'))) {
    throw new UnsupportedRoleDataVersion('不支持赤月延后放逐的亮牌状态');
  }
  if (sealedGodsNight !== undefined && sealedGodsNight !== null &&
      (!Number.isInteger(sealedGodsNight) || sealedGodsNight < 2 || sealedGodsNight > state.day + 1 || !apostles.length)) {
    throw new UnsupportedRoleDataVersion('不支持赤月封印状态');
  }
  if (deferredExile === undefined || deferredExile === null) return;
  if (typeof deferredExile !== 'object' || Array.isArray(deferredExile) ||
      !Number.isInteger(deferredExile.seat) || deferredExile.seat < 1 || deferredExile.seat > state.players.length ||
      !Number.isInteger(deferredExile.resolveOnDay) || deferredExile.resolveOnDay < 2 ||
      (state.day !== deferredExile.resolveOnDay - 1 && state.day !== deferredExile.resolveOnDay) ||
      sealedGodsNight !== deferredExile.resolveOnDay) {
    throw new UnsupportedRoleDataVersion('不支持赤月延后放逐状态');
  }
  const player = state.players[deferredExile.seat - 1];
  if (!player || player.seat !== deferredExile.seat || player.role !== 'blood_moon_apostle' ||
      !roleData(player, 'blood_moon_apostle').deferUsed || !player.revealed || player.revealedAs !== 'blood_moon_apostle') {
    throw new UnsupportedRoleDataVersion('不支持赤月延后放逐的座位状态');
  }
}

function validateCupidState(state: GameState): void {
  const validSeat = (seat: unknown): seat is Seat => Number.isInteger(seat) && (seat as number) >= 1 && (seat as number) <= state.players.length;
  const lovers = state.lovers;
  if (lovers != null && (typeof lovers !== 'object' || !Array.isArray(lovers.seats) || lovers.seats.length !== 2 ||
      !lovers.seats.every(validSeat) || lovers.seats[0] === lovers.seats[1] || !validSeat(lovers.cupid) ||
      lovers.seats.includes(lovers.cupid) || state.players[lovers.cupid - 1].role !== 'cupid' ||
      typeof lovers.isThirdParty !== 'boolean' || lovers.isThirdParty !==
        (getRole(state.players[lovers.seats[0] - 1].role).faction !== getRole(state.players[lovers.seats[1] - 1].role).faction))) {
    throw new UnsupportedRoleDataVersion('不支持情侣状态');
  }
  const admirer = state.admirer;
  if (admirer != null && (typeof admirer !== 'object' || !validSeat(admirer.seat) || !validSeat(admirer.target) ||
      admirer.seat === admirer.target || state.players[admirer.seat - 1].role !== 'admirer')) {
    throw new UnsupportedRoleDataVersion('不支持暗恋者状态');
  }
  const reflectsSkills = state.rules.values['time_wolf.reflectSkills'] === true;
  const curse = state.crowCurse;
  if (curse != null && (typeof curse !== 'object' || !validSeat(curse.target) || !Number.isInteger(curse.day) ||
      curse.day < 1 || curse.day > state.day || !state.players.some((player) => player.role === 'crow' &&
        (curse.selectedTarget === undefined || (reflectsSkills && validSeat(curse.selectedTarget) && curse.target === player.seat)) &&
        roleData(player, 'crow').log.some((entry) => entry.night === curse.day && entry.target === (curse.selectedTarget ?? curse.target))))) {
    throw new UnsupportedRoleDataVersion('不支持乌鸦标记状态');
  }
  const night = state.night;
  if (night && (reflectsSkills ? night.sealedSeat !== undefined : night.timeReflectionTarget !== undefined)) {
    throw new UnsupportedRoleDataVersion('蚀时封锁状态与开局规则不一致');
  }
  const sealed = reflectsSkills ? night?.timeReflectionTarget : night?.sealedSeat;
  if (sealed != null && (!validSeat(sealed) || !state.players.some((player) => player.role === 'time_wolf_queen' &&
      roleData(player, 'time_wolf_queen').log.some((entry) => entry.night === state.day && entry.target === sealed)))) {
    throw new UnsupportedRoleDataVersion('不支持蚀时封锁状态');
  }
}

/** 无版本旧数据按 v0 处理。迁移发生时复制；不会改写传入存档、规则、事件或行动。 */
export function migrateGameState(state: GameState): GameState {
  let result = state;
  for (let i = 0; i < state.players.length; i++) {
    const original = state.players[i];
    const schema = schemas.get(original.role);
    const version = original.dataVersion ?? 0;
    if (schema && (!Number.isInteger(version) || version < 0 || version > schema.version)) {
      throw new UnsupportedRoleDataVersion(`不支持 ${original.role} 私有数据版本 ${version}`);
    }
    if (!schema) continue;
    if (version === schema.version) {
      schema.validate?.(original, state);
      continue;
    }
    if (result === state) result = structuredClone(state);
    const player = result.players[i];
    let current = version;
    while (current < schema.version) player.data = schema.migrate(player.data, current++, player, result);
    player.dataVersion = schema.version;
    schema.validate?.(player, result);
  }
  validateBloodMoonState(result);
  validateCupidState(result);
  for (const player of result.players) {
    const ids = new Set<string>();
    for (const instance of player.abilities ?? []) {
      let definition: ReturnType<typeof getAbility>;
      try { definition = getAbility(instance.definition); }
      catch { throw new UnsupportedRoleDataVersion(`未注册的存档能力：${instance.definition}`); }
      if (instance.version !== definition.version) throw new UnsupportedRoleDataVersion(`不支持能力 ${instance.definition} 数据版本 ${instance.version}`);
      if (definition.validateState && !definition.validateState(instance, player, result)) {
        throw new UnsupportedRoleDataVersion(`不支持能力 ${instance.definition} 数据的结构`);
      }
      if (ids.has(instance.id)) throw new UnsupportedRoleDataVersion(`重复的存档能力实例：${instance.id}`);
      ids.add(instance.id);
    }
  }
  return result;
}
