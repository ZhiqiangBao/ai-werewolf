import { gameText } from '@werewolf/protocol';
import type { Seat } from '@werewolf/protocol';
import type { Ctx } from './context';
import { seatLabel } from './text';

export function isNightFeared(ctx: Ctx, seat: Seat): boolean {
  return ctx.state.night?.feared === seat;
}
export function isNightSealed(ctx: Ctx, seat: Seat): boolean {
  const role = ctx.roleOf(seat);
  return !!ctx.state.night && ctx.state.sealedGodsNight === ctx.state.day && role.faction === 'good' && role.category === 'god';
}
export function isNightBlocked(ctx: Ctx, seat: Seat): boolean {
  return isNightFeared(ctx, seat) || isNightSealed(ctx, seat) || ctx.state.night?.sealedSeat === seat;
}

/** 已通过提交校验的技能在作用时反弹，记录只交给上帝视角。 */
export function reflectSealedSkill(ctx: Ctx, actor: Seat, target: Seat): Seat {
  const night = ctx.state.night;
  if (night?.timeReflectionTarget !== target || target === actor) return target;
  const text = gameText(ctx.rules.locale, '{0}受到蚀时封锁，{1}对其施放的技能转回了施法者。', seatLabel(target, ctx.rules.locale), seatLabel(actor, ctx.rules.locale));
  night.lines.push(text);
  ctx.god('time_wolf.reflected', text, { actor, target, reflectedTo: actor });
  return actor;
}

/** 只向对应席位通知，每种封锁每晚最多通知一次。 */
export function notifyNightBlocked(ctx: Ctx, seat: Seat, includeSeal = true): void {
  const night = ctx.state.night;
  if (!night) return;
  if (isNightFeared(ctx, seat) && !night.fearNotified) {
    night.fearNotified = true;
    ctx.priv([seat], 'nightmare.feared', gameText(ctx.rules.locale, '你今晚被噩梦之影恐惧，无法使用技能。'), {});
    night.lines.push(gameText(ctx.rules.locale, '{0}受到恐惧，无法使用夜间技能', seatLabel(seat, ctx.rules.locale)));
  }
  if (night.sealedSeat === seat && !night.timeSealNotified) {
    night.timeSealNotified = true;
    ctx.priv([seat], 'time_wolf.sealed', gameText(ctx.rules.locale, '你今晚受到蚀时封锁，无法使用主动夜间技能。'), {});
    night.lines.push(gameText(ctx.rules.locale, '{0}受到蚀时封锁，无法使用夜间技能', seatLabel(seat, ctx.rules.locale)));
  }
  if (includeSeal && isNightSealed(ctx, seat) && !night.sealedNotified?.includes(seat)) {
    (night.sealedNotified ??= []).push(seat);
    ctx.priv([seat], 'blood_moon.sealed', gameText(ctx.rules.locale, '你今晚受到赤月封印，无法使用主动夜间技能。'), {});
    night.lines.push(gameText(ctx.rules.locale, '{0}受到赤月封印，无法使用主动夜间技能', seatLabel(seat, ctx.rules.locale)));
  }
}
