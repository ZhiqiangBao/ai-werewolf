import { gameText } from '@werewolf/protocol';
import type { NightActionRound, Seat, ToolSpec } from '@werewolf/protocol';
import { isNightBlocked, notifyNightBlocked, reflectSealedSkill } from '../night-block';
import { roleData } from '../role-data';
import { seatLabel } from '../text';
import { err, seatParam } from '../tools';
import type { RoleModule } from '../types';

function actionTool(seats: Seat[], locale?: string): ToolSpec {
  return {
    name: 'crow_curse',
    title: gameText(locale, '标记'),
    description: gameText(locale, '选择一名其他存活玩家标记，或本夜跳过。'),
    params: [seatParam('targetSeat', gameText(locale, '标记目标'), seats, gameText(locale, '本夜跳过'))],
  };
}
export const crow: RoleModule = {
  id: 'crow',
  name: '乌鸦',
  faction: 'good',
  category: 'god',
  maxPerGame: 1,

  summary: '每夜可标记一人，次日首轮放逐投票增加一张普通票。',
  nightPhase: { id: 'crow', order: 42 },

  tools: (context) => [actionTool(context.seats.filter((seat) => seat !== context.seat), context.rules.locale)],
  setup(ctx, seats) {
    for (const seat of seats) roleData(ctx.player(seat), 'crow').log = [];
  },
  appendix(ctx, seat) {
    const log = roleData(ctx.player(seat), 'crow').log;
    const history = log.map((entry) => gameText(ctx.rules.locale, '第{0}夜 {1}', entry.night,
      entry.target === null ? gameText(ctx.rules.locale, '跳过') : seatLabel(entry.target, ctx.rules.locale)));
    const stepType = 'night:crow';
    const awaitingAction = ctx.state.phase === 'night' &&
      (ctx.state.pending?.step.type === stepType || ctx.state.agenda.some((step) => step.type === stepType));
    const nextNight = awaitingAction ? ctx.state.day : ctx.state.day + 1;
    const last = log.at(-1);
    const banned = last?.night === nextNight - 1 ? last.target : null;
    return [
      history.length ? gameText(ctx.rules.locale, '你的标记记录：{0}。', history.join('；'))
        : gameText(ctx.rules.locale, '你还没有标记记录。'),
      gameText(ctx.rules.locale, '第{0}夜禁标记座位：{1}。', nextNight,
        banned === null ? gameText(ctx.rules.locale, '无') : seatLabel(banned, ctx.rules.locale)),
    ];
  },
  ruleCard: (rules) => [gameText(rules.locale, '乌鸦：每夜可标记一名其他存活玩家或跳过，不能连续两夜标记同一人。'),
    gameText(rules.locale, '标记目标次日仍存活时，首轮放逐投票额外计入一张普通票；PK 投票不再加票。')],
  steps: {
    'night:crow': {
      validateBeforeStrict: true,
      run(ctx, step) {
        const actors = ctx.seatsOf('crow').filter((seat) => {
          if (isNightBlocked(ctx, seat)) {
            notifyNightBlocked(ctx, seat);
            return false;
          }
          return true;
        });
        if (!actors.length) return;
        ctx.ask({
          step,
          actors,
          tools: (seat) => {
            const last = roleData(ctx.player(seat), 'crow').log.at(-1);
            const banned = last?.night === ctx.state.day - 1 ? last.target : null;
            const targets = ctx.alive().filter((target) => target !== seat && target !== banned);
            return [actionTool(targets, ctx.rules.locale)];
          },
          prompt: () => gameText(ctx.rules.locale, '请选择今晚标记的其他存活玩家，或跳过。'),
          title: gameText(ctx.rules.locale, '第{0}夜 · 乌鸦', ctx.state.day),
          publicStage: gameText(ctx.rules.locale, '夜晚'),
        });
      },
      validate(ctx, _step, seat, call) {
        const last = roleData(ctx.player(seat), 'crow').log.at(-1);
        if (call.args.targetSeat === seat) return err('TARGET_SELF_FORBIDDEN', gameText(ctx.rules.locale, '不能选择自己'));
        if (call.args.targetSeat !== null && last?.night === ctx.state.day - 1 && last.target === call.args.targetSeat)
          return err('CROW_REPEAT', gameText(ctx.rules.locale, '不能连续两夜标记同一玩家'));
        return null;
      },
      decide(ctx, _step, subs) {
        for (const [raw, call] of Object.entries(subs)) {
          const actor = Number(raw);
          const target = (call.args.targetSeat as Seat | null) ?? null;
          roleData(ctx.player(actor), 'crow').log.push({ night: ctx.state.day, target });
          const round: NightActionRound = {
            roundKind: 'crow',
            roundId: `night-${ctx.state.day}-crow`,
            actionKind: target === null ? 'skip' : 'skill',
            actorSeatId: actor,
            targetSeatId: target,
          };
          if (target === null) {
            ctx.state.crowCurse = null;
            ctx.priv([actor], 'crow.skip', gameText(ctx.rules.locale, '你本夜没有标记任何人。'), {}, round);
          } else {
            ctx.priv([actor], 'crow.mark',
              gameText(ctx.rules.locale, '你今晚标记了{0}。', seatLabel(target, ctx.rules.locale)), { target }, round);
            const marked = reflectSealedSkill(ctx, actor, target);
            ctx.state.crowCurse = { day: ctx.state.day, target: marked, ...(marked === target ? {} : { selectedTarget: target }) };
          }
          ctx.state.night!.lines.push(target === null ? gameText(ctx.rules.locale, '乌鸦（{0}）未标记', seatLabel(actor, ctx.rules.locale))
            : gameText(ctx.rules.locale, '乌鸦（{0}）标记{1}', seatLabel(actor, ctx.rules.locale), seatLabel(target, ctx.rules.locale)));
        }
      },
      fallback: () => ({ tool: 'crow_curse', args: { targetSeat: null } }),
    },
  },
};
