import { gameText } from '@werewolf/protocol';
import { notifyNightBlocked } from '../night-block';
import type { NightActionRound, Seat, ToolSpec } from '@werewolf/protocol';
import type { Ctx } from '../context';
import { roleData } from '../role-data';
import { getRole } from '../registry';
import { seatLabel } from '../text';
import { err, seatParam } from '../tools';
import type { RoleModule } from '../types';
import { inspectionAppendix, inspectionKnowledge, inspectionTargets } from './inspection';
import { wolfKillTargets } from './werewolf';

function inspectTool(targets: Seat[], locale?: string): ToolSpec {
  return { name: 'gargoyle_inspect', title: gameText(locale, '石像鬼查验'),
    description: gameText(locale, '查验一名其他存活玩家的身份表现，或选择本夜不查验。'),
    params: [seatParam('target', gameText(locale, '查验目标'), targets, gameText(locale, '本夜不查验'))] };
}
function knifeTool(targets: Seat[], allowEmpty: boolean, locale?: string): ToolSpec {
  return { name: 'gargoyle_kill', title: gameText(locale, '石像鬼继承狼刀'),
    description: gameText(locale, '独立选择今晚的狼刀目标。'),
    params: [seatParam('target', gameText(locale, '刀口'), targets, allowEmpty ? gameText(locale, '空刀') : undefined)] };
}
function round(ctx: Ctx, actor: Seat, actionKind: 'skill' | 'skip' | 'kill', target: Seat | null): NightActionRound {
  return { roundKind: 'gargoyle', roundId: `night-${ctx.state.day}-gargoyle`, actionKind, actorSeatId: actor, targetSeatId: target };
}

export const gargoyle: RoleModule = {
  id: 'gargoyle', name: '石像鬼', faction: 'wolf', category: 'wolf', maxPerGame: 1,
  inspectAs: 'wolf', wolfTeam: false, canExplode: false,
  summary: '不与狼队互认；接刀前每夜可查验具体身份，接刀后停止查验并独立落刀。',
  nightPhase: { id: 'gargoyle', order: 32 },
  nightPhases: [{ id: 'werewolf', order: 20, name: '狼人', shared: true }],
  tools: ({ seat, seats, rules }) => [
    inspectTool(seats.filter((target) => target !== seat), rules.locale),
    knifeTool(seats.filter((target) => rules.values['wolf.allowTeammateTarget'] || target !== seat), rules.values['wolf.allowEmpty'] === true, rules.locale),
  ],
  setup(ctx, seats) {
    for (const seat of seats) Object.assign(roleData(ctx.player(seat), 'gargoyle'), { knifeFromNight: null, roleChecks: [] });
  },
  nightStart(ctx) {
    if (ctx.wolfTeam().length) return;
    for (const seat of ctx.seatsOf('gargoyle')) {
      const data = roleData(ctx.player(seat), 'gargoyle');
      if (data.knifeFromNight !== null) continue;
      data.knifeFromNight = ctx.state.day;
      ctx.priv([seat], 'gargoyle.inherit', gameText(ctx.rules.locale, '普通狼队已经全部出局，你从今晚起接刀，不再查验。'), { night: ctx.state.day });
    }
  },
  soloWolfKnife(ctx) {
    return ctx.seatsOf('gargoyle').filter((seat) => roleData(ctx.player(seat), 'gargoyle').knifeFromNight !== null)
      .map((seat) => ({ type: 'gargoyle.knife', seat }));
  },
  knowledge: inspectionKnowledge,
  appendix(ctx, seat) {
    const data = roleData(ctx.player(seat), 'gargoyle');
    return [gameText(ctx.rules.locale, '你不与普通狼队互认，不参与狼队密谈，也不能自爆。'),
      data.knifeFromNight === null ? gameText(ctx.rules.locale, '你尚未接刀，可以查验身份表现。')
        : gameText(ctx.rules.locale, '你从第{0}夜起接刀，不再查验。', data.knifeFromNight),
      inspectionAppendix(ctx, seat)];
  },
  ruleCard(rules) {
    return [gameText(rules.locale, '石像鬼：属于狼人阵营，但不与普通狼队互认，不参与狼队密谈和落刀，也不能自爆。'),
      gameText(rules.locale, '接刀前每夜可查验一名其他存活玩家的身份表现，也可跳过；不能重复查验同一玩家，查验结果仅本人可见。'),
      gameText(rules.locale, '当普通狼队全部出局，从紧接的夜晚起独立接刀并停止查验；落刀遵循本局空刀和自刀规则。')];
  },
  steps: {
    'night:gargoyle': {
      run(ctx, step) {
        const actors = ctx.seatsOf('gargoyle').filter((seat) => {
          if (ctx.state.night?.sealedSeat === seat) { notifyNightBlocked(ctx, seat); return false; }
          return roleData(ctx.player(seat), 'gargoyle').knifeFromNight === null && inspectionTargets(ctx, seat).length > 0;
        });
        if (!actors.length) return;
        ctx.ask({ step, actors, tools: (seat) => [inspectTool(inspectionTargets(ctx, seat), ctx.rules.locale)],
          prompt: () => gameText(ctx.rules.locale, '请选择一名未查验的其他存活玩家，或本夜不查验。'),
          title: gameText(ctx.rules.locale, '第{0}夜 · 石像鬼查验', ctx.state.day), publicStage: gameText(ctx.rules.locale, '夜晚') });
      },
      validate(ctx, _step, seat, call) {
        const target = call.args.target;
        return typeof target === 'number' && roleData(ctx.player(seat), 'gargoyle').roleChecks.some((entry) => entry.target === target)
          ? err('GARGOYLE_REPEAT', gameText(ctx.rules.locale, '石像鬼不能重复查验同一玩家')) : null;
      },
      decide(ctx, _step, subs) {
        for (const [raw, call] of Object.entries(subs)) {
          const actor = Number(raw);
          const target = (call.args.target as Seat | null) ?? null;
          if (target === null) {
            ctx.priv([actor], 'gargoyle.skip', gameText(ctx.rules.locale, '你本夜没有查验。'), {}, round(ctx, actor, 'skip', null));
            continue;
          }
          const mod = ctx.roleOf(target);
          const role = mod.inspectRole?.(ctx, target) ?? mod.id;
          const roleName = gameText(ctx.rules.locale, getRole(role).name);
          roleData(ctx.player(actor), 'gargoyle').roleChecks.push({ night: ctx.state.day, target, role });
          ctx.priv([actor], 'gargoyle.result', gameText(ctx.rules.locale, '查验结果：{0}的身份表现为{1}。', seatLabel(target, ctx.rules.locale), roleName),
            { target, role, roleName }, round(ctx, actor, 'skill', target));
          ctx.state.night?.lines.push(gameText(ctx.rules.locale, '石像鬼（{0}）查验{1}：{2}', seatLabel(actor, ctx.rules.locale), seatLabel(target, ctx.rules.locale), roleName));
        }
      },
      fallback: () => ({ tool: 'gargoyle_inspect', args: { target: null } }),
    },
    'gargoyle.knife': {
      run(ctx, step) {
        const seat = step.seat as Seat;
        if (!ctx.isAlive(seat) || ctx.wolfTeam().length) return;
        if (ctx.state.night?.sealedSeat === seat) { notifyNightBlocked(ctx, seat); return; }
        const targets = wolfKillTargets(ctx, seat);
        const allowEmpty = ctx.opt<boolean>('wolf.allowEmpty');
        if (!targets.length && !allowEmpty) return;
        ctx.ask({ step, actors: [seat], tools: () => [knifeTool(targets, allowEmpty, ctx.rules.locale)],
          prompt: () => gameText(ctx.rules.locale, '你已接刀，请独立提交今晚刀口。'),
          title: gameText(ctx.rules.locale, '第{0}夜 · 石像鬼接刀', ctx.state.day), publicStage: gameText(ctx.rules.locale, '夜晚') });
      },
      decide(ctx, step, subs) {
        const seat = step.seat as Seat;
        const target = (subs[seat].args.target as Seat | null) ?? null;
        const night = ctx.state.night!;
        night.knife = target;
        if (target !== null) night.attacks.push({ target, kind: 'wolf', by: [seat] });
        ctx.priv([seat], 'gargoyle.knife', target === null ? gameText(ctx.rules.locale, '你今晚选择空刀。') : gameText(ctx.rules.locale, '你的刀口选择了{0}。', seatLabel(target, ctx.rules.locale)), { target }, round(ctx, seat, 'kill', target));
        night.lines.push(gameText(ctx.rules.locale, '石像鬼（{0}）接刀：{1}', seatLabel(seat, ctx.rules.locale), target === null ? gameText(ctx.rules.locale, '空刀') : seatLabel(target, ctx.rules.locale)));
      },
      fallback(ctx, step) {
        const seat = step.seat as Seat;
        const target = ctx.opt<boolean>('wolf.allowEmpty') ? null : wolfKillTargets(ctx, seat)[0] ?? null;
        return { tool: 'gargoyle_kill', args: { target } };
      },
    },
  },
};
