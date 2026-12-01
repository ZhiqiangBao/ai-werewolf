import { gameText } from '@werewolf/protocol';
import type { Seat, ToolSpec } from '@werewolf/protocol';
import type { Ctx } from '../context';
import type { SpeechKind } from '../flow/day';
import { roleData } from '../role-data';
import { seatLabel } from '../text';
import { seatParam } from '../tools';
import type { RoleModule } from '../types';

export function knightDuelTool(targets: Seat[], locale?: string): ToolSpec {
  return {
    name: 'knight_duel',
    title: gameText(locale, '骑士决斗'),
    description: gameText(locale, '选择一名其他存活玩家决斗。'),
    params: [seatParam('target', gameText(locale, '决斗目标'), targets)],
  };
}
export function canKnightDuel(ctx: Ctx, seat: Seat, kind: SpeechKind): boolean {
  const player = ctx.player(seat);
  return kind === 'discussion' && player.alive && player.role === 'knight' && !roleData(player, 'knight').used;
}

export function resolveKnightDuel(ctx: Ctx, seat: Seat, target: Seat): void {
  const locale = ctx.rules.locale;
  const outcome = ctx.roleOf(target).faction === 'wolf' ? 'wolf' : 'good';
  const player = ctx.player(seat);
  const data = roleData(player, 'knight');
  data.used = true;
  data.duel = { day: ctx.state.day, target, outcome };

  // 先公开骑士身份和决斗，再公布阵营结果；不揭示目标具体身份。
  player.revealed = true;
  player.revealedAs = 'knight';
  ctx.pub('knight.duel', gameText(locale, '骑士（{0}）向{1}发起决斗。', seatLabel(seat, locale), seatLabel(target, locale)),
    { actor: seat, target, role: 'knight' });
  const batch = ctx.newBatch();
  const dead = outcome === 'wolf' ? target : seat;
  ctx.kill(dead, { via: 'duel', causes: ['duel'], by: seat, batch });
  const resultText = outcome === 'wolf'
    ? gameText(locale, '{0}是狼人阵营，决斗出局。', seatLabel(target, locale))
    : gameText(locale, '{0}是好人阵营，骑士决斗失败出局。', seatLabel(target, locale));
  ctx.pub(`knight.duel.${outcome}`, resultText, { actor: seat, target, seat: dead, alignment: outcome });

  // 中狼取消当日议程；中好人保留后续讨论。两者都先结算死亡批次。
  if (outcome === 'wolf') ctx.state.agenda = ctx.state.agenda.filter((step) => !step.cancelOnExplode);
  ctx.pushFront({ type: 'deaths.batch', batch, mode: 'standard' });
}

export const knight: RoleModule = {
  // 觉醒隐狼模仿骑士时按现有无技能处理，不授予白天决斗。
  id: 'knight',
  name: '骑士',
  faction: 'good',
  category: 'god',
  maxPerGame: 1,
  summary: '白天普通讨论轮到本人时，整局可决斗一次。',
  tools: ({ seats, seat, rules }) => [knightDuelTool(seats.filter((target) => target !== seat), rules.locale)],
  setup(ctx, seats) {
    for (const seat of seats) Object.assign(roleData(ctx.player(seat), 'knight'), { used: false, duel: null });
  },
  appendix(ctx, seat) {
    const duel = roleData(ctx.player(seat), 'knight').duel;
    const locale = ctx.rules.locale;
    return [
      duel
        ? gameText(locale, '你已在第{0}天对{1}发动决斗，裁定目标属于{2}。', duel.day, seatLabel(duel.target, locale),
          gameText(locale, duel.outcome === 'wolf' ? '狼人阵营' : '好人阵营'))
        : gameText(locale, '你尚未使用决斗。'),
      gameText(locale, '发动决斗时公开骑士身份；尚未发动时不会因决斗亮牌。'),
    ];
  },
  ruleCard(rules) {
    return [gameText(rules.locale, '骑士：整局一次，只能在白天普通讨论轮到本人发言时，向一名其他存活玩家发起决斗并公开身份。目标为狼人阵营则目标出局，当天剩余讨论及放逐取消并入夜；目标为好人阵营则骑士出局，胜负未分时继续讨论和投票。决斗出局者没有遗言。')];
  },
};
