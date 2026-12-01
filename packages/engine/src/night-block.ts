import { gameText } from '@werewolf/protocol';
import type { Seat } from '@werewolf/protocol';
import type { Ctx } from './context';
import { seatLabel } from './text';

export function isNightBlocked(ctx: Ctx, seat: Seat): boolean {
  return ctx.state.night?.feared === seat;
}

/** 只通知受到封锁的本人；重复检查不会重复发送。 */
export function notifyNightBlocked(ctx: Ctx, seat: Seat): void {
  const night = ctx.state.night;
  if (!night || night.feared !== seat || night.fearNotified) return;
  night.fearNotified = true;
  ctx.priv([seat], 'nightmare.feared', gameText(ctx.rules.locale, '你今晚被噩梦之影恐惧，无法使用技能。'), {});
  night.lines.push(gameText(ctx.rules.locale, '{0}受到恐惧，无法使用夜间技能', seatLabel(seat, ctx.rules.locale)));
}
