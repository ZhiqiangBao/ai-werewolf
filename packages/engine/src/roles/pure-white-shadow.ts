import { gameText } from '@werewolf/protocol';
import type { NightActionRound, Seat, ToolSpec } from '@werewolf/protocol';
import type { Ctx } from '../context';
import { isNightBlocked, notifyNightBlocked } from '../night-block';
import { roleData } from '../role-data';
import { getRole } from '../registry';
import { seatLabel } from '../text';
import { err, seatParam } from '../tools';
import type { RoleModule } from '../types';

export type ShadowRole = 'wolf_witch' | 'pure_white_maiden';
export interface ShadowConfig {
  id: ShadowRole;
  event: 'wolf_witch' | 'pure_white';
  name: string;
  canTarget(ctx: Ctx, target: Seat): boolean;
  kills(ctx: Ctx, target: Seat): boolean;
}
export const shadowChecks = (ctx: Ctx, seat: Seat, id: ShadowRole) => roleData(ctx.player(seat), id).roleChecks;
export function shadowTool(event: string, seats: Seat[], locale?: string): ToolSpec {
  return { name: `${event}_inspect`, title: gameText(locale, '查验具体身份'),
    description: gameText(locale, '查验一名其他存活玩家的身份表现，或本夜不查验。'),
    params: [seatParam('targetSeat', gameText(locale, '查验目标'), seats, gameText(locale, '本夜不查验'))] };
}
export function shadowSteps(config: ShadowConfig): NonNullable<RoleModule['steps']> {
  const { id, event, name } = config;
  const tool = `${event}_inspect`;
  const checks = (ctx: Ctx, seat: Seat) => shadowChecks(ctx, seat, id);
  const targets = (ctx: Ctx, seat: Seat) => ctx.alive().filter((target) => target !== seat && config.canTarget(ctx, target));
  const inspectTool = (seats: Seat[], locale?: string) => shadowTool(event, seats, locale);
  return {
      [`night:${id}`]: {
        run(ctx, step) {
          const actors = ctx.seatsOf(id).filter((seat) => {
            if (isNightBlocked(ctx, seat)) { notifyNightBlocked(ctx, seat); return false; }
            return true;
          });
          if (!actors.length) return;
          ctx.ask({ step, actors, tools: (seat) => [inspectTool(targets(ctx, seat), ctx.rules.locale)],
            prompt: () => gameText(ctx.rules.locale, '请选择本夜查验目标，或本夜不查验。'),
            title: gameText(ctx.rules.locale, '第{0}夜 · {1}查验', ctx.state.day, gameText(ctx.rules.locale, name)),
            publicStage: gameText(ctx.rules.locale, '夜晚') });
        },
        validate(ctx, _step, seat, call) {
          const target = call.args.targetSeat;
          if (target === seat) return err('TARGET_SELF_FORBIDDEN', gameText(ctx.rules.locale, '不能查验自己'));
          if (typeof target === 'number' && target >= 1 && target <= ctx.playerCount && !config.canTarget(ctx, target))
            return err('INVALID_ARGUMENT', gameText(ctx.rules.locale, '狼巫不能查验狼队友'));
          return null;
        },
        decide(ctx, _step, subs) {
          for (const [raw, call] of Object.entries(subs)) {
            const actor = Number(raw);
            const target = (call.args.targetSeat as Seat | null) ?? null;
            const round: NightActionRound = { roundKind: event, roundId: `night-${ctx.state.day}-${event}`,
              actionKind: target === null ? 'skip' : 'skill', actorSeatId: actor, targetSeatId: target };
            if (target === null) {
              ctx.priv([actor], `${event}.skip`, gameText(ctx.rules.locale, '本夜没有查验。'), {}, round);
              ctx.state.night!.lines.push(gameText(ctx.rules.locale, '{0}（{1}）本夜不查验。', gameText(ctx.rules.locale, name), seatLabel(actor, ctx.rules.locale)));
              continue;
            }
            const mod = ctx.roleOf(target);
            const role = mod.inspectRole?.(ctx, target) ?? mod.id;
            const roleName = gameText(ctx.rules.locale, getRole(role).name);
            checks(ctx, actor).push({ night: ctx.state.day, target, role });
            ctx.priv([actor], `${event}.result`, gameText(ctx.rules.locale, '查验结果：{0}的身份表现为{1}。', seatLabel(target, ctx.rules.locale), roleName),
              { target, role, roleName }, round);
            ctx.state.night!.lines.push(gameText(ctx.rules.locale, '{0}（{1}）查验{2}：{3}', gameText(ctx.rules.locale, name), seatLabel(actor, ctx.rules.locale), seatLabel(target, ctx.rules.locale), roleName));
            if (ctx.state.day >= 2 && config.kills(ctx, target)) {
              ctx.state.night!.attacks.push({ target, kind: event, by: [actor] });
            }
          }
        },
        fallback: () => ({ tool, args: { targetSeat: null } }),
      },
    };
}
