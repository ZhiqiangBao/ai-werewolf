import { gameText } from '@werewolf/protocol';
import type { NightActionRound, Seat, ToolSpec } from '@werewolf/protocol';
import { roleData } from '../role-data';
import { seatLabel } from '../text';
import { err, seatParam } from '../tools';
import type { RoleModule } from '../types';
import { notifyNightBlocked } from '../night-block';
import { werewolf } from './werewolf';

function fearTool(targets: Seat[], locale?: string): ToolSpec {
  return { name: 'nightmare_fear', title: gameText(locale, '恐惧'),
    description: gameText(locale, '选择一名存活玩家恐惧，或本夜不恐惧。'),
    params: [seatParam('target', gameText(locale, '恐惧目标'), targets, gameText(locale, '本夜不恐惧'))] };
}

export const nightmare: RoleModule = {
  id: 'nightmare', name: '噩梦之影', faction: 'wolf', category: 'wolf', maxPerGame: 1,
  inspectAs: 'wolf', wolfTeam: true, canExplode: true,
  summary: '参与狼队行动；每夜可恐惧一人，使其夜间技能受阻，恐惧狼人会使狼队失刀。',
  nightPhase: { id: 'nightmare', order: 4 },
  nightPhases: [{ id: 'werewolf', order: 20, name: '狼人', shared: true }],
  tools: (context) => [...werewolf.tools!(context), fearTool(context.seats, context.rules.locale)],
  setup(ctx, seats) {
    for (const seat of seats) Object.assign(roleData(ctx.player(seat), 'nightmare'), { last: null, log: [] });
    if (!ctx.events.some((event) => event.type === 'wolf.team')) werewolf.setup?.(ctx, seats);
  },
  appendix(ctx, seat) {
    const { log } = roleData(ctx.player(seat), 'nightmare');
    const latest = log.at(-1);
    const beforeChoice = ctx.state.phase === 'night' && latest?.night !== ctx.state.day;
    const referenceNight = beforeChoice ? ctx.state.day - 1 : ctx.state.day;
    const previous = latest?.night === referenceNight ? latest : undefined;
    const locale = ctx.rules.locale;
    const records = log.map((entry) => gameText(locale, '第{0}夜 {1}', entry.night,
      entry.target === null ? gameText(locale, '未恐惧') : seatLabel(entry.target, locale)));
    return [...(werewolf.appendix?.(ctx, seat) ?? []),
      records.length ? gameText(locale, '你的恐惧记录：{0}。', records.join('；')) : gameText(locale, '你还没有恐惧记录。'),
      previous?.target !== null && previous?.target !== undefined
        ? gameText(locale, beforeChoice ? '今晚不能恐惧{0}。' : '下一夜不能恐惧{0}。', seatLabel(previous.target, locale))
        : gameText(locale, beforeChoice ? '今晚没有禁恐目标。' : '下一夜没有禁恐目标。')];
  },
  ruleCard(rules) {
    return [gameText(rules.locale, '噩梦之影：参与狼队密谈、落刀和自爆。每夜最先选择一名存活玩家恐惧，也可跳过；可以选择自己或狼队友，但不能连续两夜恐惧同一人。'),
      ...(rules.nightmareRecognitionVersion === 2 && rules.values['wolf.knowTeammates'] ? [gameText(rules.locale, '首夜选择恐惧时，噩梦之影与其他狼人互不知晓。随后到狼队首次睁眼时，狼队成员互认；即使当夜失刀，也会互认。')] : []),
      gameText(rules.locale, '被恐惧的夜间神职当夜不能使用技能，女巫也不会收到刀口；猎人或狼王当夜出局时不能开枪，白天被放逐不受影响。'),
      gameText(rules.locale, '恐惧狼人阵营成员时，狼队当夜不能密谈或落刀；狼队只获知失刀，不获知被恐惧者。摄梦保护不能解除恐惧；摄梦人被恐惧时无法梦游，连续梦游中断。')];
  },
  steps: {
    'night:nightmare': {
      validateBeforeStrict: true,
      run(ctx, step) {
        const actors = ctx.seatsOf('nightmare');
        if (!actors.length) return;
        ctx.ask({ step, actors, tools: (seat) => {
          const previous = roleData(ctx.player(seat), 'nightmare');
          const last = previous.log.at(-1);
          return [fearTool(ctx.alive().filter((target) => last?.night !== ctx.state.day - 1 || target !== previous.last), ctx.rules.locale)];
        }, prompt: () => gameText(ctx.rules.locale, '请选择今晚恐惧的存活玩家，或本夜不恐惧。'),
          title: gameText(ctx.rules.locale, '第{0}夜 · 噩梦之影', ctx.state.day), publicStage: gameText(ctx.rules.locale, '夜晚') });
      },
      validate(ctx, _step, seat, call) {
        const data = roleData(ctx.player(seat), 'nightmare');
        const last = data.log.at(-1);
        return call.args.target !== null && call.args.target === data.last && last?.night === ctx.state.day - 1
          ? err('FEAR_REPEAT', gameText(ctx.rules.locale, '不能连续两夜恐惧同一玩家')) : null;
      },
      decide(ctx, _step, subs) {
        for (const [raw, call] of Object.entries(subs)) {
          const seat = Number(raw);
          const target = (call.args.target as Seat | null) ?? null;
          const data = roleData(ctx.player(seat), 'nightmare');
          data.last = target;
          data.log.push({ night: ctx.state.day, target });
          ctx.state.night!.feared = target;
          const round: NightActionRound = { roundKind: 'nightmare', roundId: `night-${ctx.state.day}-nightmare`,
            actionKind: target === null ? 'skip' : 'skill', actorSeatId: seat, targetSeatId: target };
          if (target === null) ctx.priv([seat], 'nightmare.skip', gameText(ctx.rules.locale, '你本夜没有恐惧任何人。'), {}, round);
          else {
            ctx.priv([seat], 'nightmare.fear', gameText(ctx.rules.locale, '你今晚恐惧了{0}。', seatLabel(target, ctx.rules.locale)), { target }, round);
            const victim = ctx.player(target);
            if (victim.role === 'hunter' || (ctx.roleOf(target).faction === 'good' && victim.abilities?.some((ability) => ability.active && ability.definition === 'hunter'))) notifyNightBlocked(ctx, target);
          }
          ctx.state.night!.lines.push(target === null ? gameText(ctx.rules.locale, '噩梦之影（{0}）未恐惧', seatLabel(seat, ctx.rules.locale))
            : gameText(ctx.rules.locale, '噩梦之影（{0}）恐惧{1}', seatLabel(seat, ctx.rules.locale), seatLabel(target, ctx.rules.locale)));
        }
      },
      fallback: () => ({ tool: 'nightmare_fear', args: { target: null } }),
    },
  },
};
