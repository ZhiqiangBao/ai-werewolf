import { gameText } from '@werewolf/protocol';
import type { NightActionRound, Seat, ToolSpec } from '@werewolf/protocol';
import { isNightBlocked, notifyNightBlocked } from '../night-block';
import { roleData } from '../role-data';
import { seatLabel } from '../text';
import { err, seatParam } from '../tools';
import type { RoleModule } from '../types';
import { werewolf } from './werewolf';

function actionTool(seats: Seat[], locale?: string): ToolSpec {
  return {
    name: 'time_wolf_seal',
    title: gameText(locale, '封锁'),
    description: gameText(locale, '选择一名其他存活玩家封锁，或本夜跳过。'),
    params: [seatParam('targetSeat', gameText(locale, '封锁目标'), seats, gameText(locale, '本夜跳过'))],
  };
}
export const timeWolfQueen: RoleModule = {
  id: 'time_wolf_queen',
  name: '蚀时狼妃',
  faction: 'wolf',
  category: 'wolf',
  maxPerGame: 1,
  inspectAs: 'wolf', wolfTeam: true, canExplode: true,
  summary: '每夜可以封锁一名玩家，并参加狼队行动。',
  nightPhase: { id: 'time_wolf_queen', order: 5 },
  nightPhases: [{ id: 'werewolf', order: 20, name: '狼人', shared: true }],
  options: [{ key: 'time_wolf.reflectSkills', group: '蚀时狼妃', label: '蚀时封锁反弹技能', type: 'boolean', default: false, editable: false, optionalInLegacy: true }],
  tools: (context) => [...werewolf.tools!(context), actionTool(context.seats.filter((seat) => seat !== context.seat), context.rules.locale)],
  setup(ctx, seats) {
    for (const seat of seats) roleData(ctx.player(seat), 'time_wolf_queen').log = [];
    if (!ctx.rules.roles.includes('werewolf') && !ctx.events.some((event) => event.type === 'wolf.team')) werewolf.setup?.(ctx, seats);
  },
  appendix(ctx, seat) {
    const log = roleData(ctx.player(seat), 'time_wolf_queen').log;
    const history = log.map((entry) => gameText(ctx.rules.locale, '第{0}夜 {1}', entry.night,
      entry.target === null ? gameText(ctx.rules.locale, '跳过') : seatLabel(entry.target, ctx.rules.locale)));
    const stepType = 'night:time_wolf_queen';
    const awaitingAction = ctx.state.phase === 'night' &&
      (ctx.state.pending?.step.type === stepType || ctx.state.agenda.some((step) => step.type === stepType));
    const nextNight = awaitingAction ? ctx.state.day : ctx.state.day + 1;
    const last = log.at(-1);
    const banned = last?.night === nextNight - 1 ? last.target : null;
    return [
      ...(werewolf.appendix?.(ctx, seat) ?? []),
      history.length ? gameText(ctx.rules.locale, '你的封锁记录：{0}。', history.join('；'))
        : gameText(ctx.rules.locale, '你还没有封锁记录。'),
      gameText(ctx.rules.locale, '第{0}夜禁封锁座位：{1}。', nextNight,
        banned === null ? gameText(ctx.rules.locale, '无') : seatLabel(banned, ctx.rules.locale)),
    ];
  },
  ruleCard: (rules) => [gameText(rules.locale, '蚀时狼妃：参与狼队密谈、落刀和自爆；每夜可封锁一名其他存活玩家或跳过，不能连续两夜封锁同一人。'),
    gameText(rules.locale, rules.values['time_wolf.reflectSkills']
      ? '被封锁目标收到的查验、毒药、守护和乌鸦标记作用回施法者，摄梦在反弹时落空。狼刀与女巫解药正常处理，被封锁者仍可行动。'
      : '被封锁者当夜不能使用后续主动夜间技能，免疫狼刀与毒药，夜间出局不能开枪；已完成的行动不撤销。')],
  steps: {
    'night:time_wolf_queen': {
      validateBeforeStrict: true,
      run(ctx, step) {
        const actors = ctx.seatsOf('time_wolf_queen').filter((seat) => {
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
            const last = roleData(ctx.player(seat), 'time_wolf_queen').log.at(-1);
            const banned = last?.night === ctx.state.day - 1 ? last.target : null;
            const targets = ctx.alive().filter((target) => target !== seat && target !== banned);
            return [actionTool(targets, ctx.rules.locale)];
          },
          prompt: () => gameText(ctx.rules.locale, '请选择今晚封锁的其他存活玩家，或跳过。'),
          title: gameText(ctx.rules.locale, '第{0}夜 · 蚀时狼妃', ctx.state.day),
          publicStage: gameText(ctx.rules.locale, '夜晚'),
        });
      },
      validate(ctx, _step, seat, call) {
        const last = roleData(ctx.player(seat), 'time_wolf_queen').log.at(-1);
        if (call.args.targetSeat === seat) return err('TARGET_SELF_FORBIDDEN', gameText(ctx.rules.locale, '不能选择自己'));
        if (call.args.targetSeat !== null && last?.night === ctx.state.day - 1 && last.target === call.args.targetSeat)
          return err('TIME_WOLF_REPEAT', gameText(ctx.rules.locale, '不能连续两夜封锁同一玩家'));
        return null;
      },
      decide(ctx, _step, subs) {
        for (const [raw, call] of Object.entries(subs)) {
          const actor = Number(raw);
          const target = (call.args.targetSeat as Seat | null) ?? null;
          roleData(ctx.player(actor), 'time_wolf_queen').log.push({ night: ctx.state.day, target });
          const night = ctx.state.night!;
          if (ctx.opt<boolean>('time_wolf.reflectSkills')) {
            night.timeReflectionTarget = target;
          } else {
            night.sealedSeat = target;
            if (target !== null) {
              night.protections.push({ target, kind: 'time_seal', blocks: ['wolf', 'poison'], by: actor });
              notifyNightBlocked(ctx, target);
            }
          }
          const round: NightActionRound = {
            roundKind: 'time_wolf',
            roundId: `night-${ctx.state.day}-time_wolf`,
            actionKind: target === null ? 'skip' : 'skill',
            actorSeatId: actor,
            targetSeatId: target,
          };
          if (target === null) {
            ctx.priv([actor], 'time_wolf.skip', gameText(ctx.rules.locale, '你本夜没有封锁任何人。'), {}, round);
          } else {
            ctx.priv([actor], 'time_wolf.seal',
              gameText(ctx.rules.locale, '你今晚封锁了{0}。', seatLabel(target, ctx.rules.locale)), { target }, round);
          }
          ctx.state.night!.lines.push(target === null ? gameText(ctx.rules.locale, '蚀时狼妃（{0}）未封锁', seatLabel(actor, ctx.rules.locale))
            : gameText(ctx.rules.locale, '蚀时狼妃（{0}）封锁{1}', seatLabel(actor, ctx.rules.locale), seatLabel(target, ctx.rules.locale)));
        }
      },
      fallback: () => ({ tool: 'time_wolf_seal', args: { targetSeat: null } }),
    },
  },
};
