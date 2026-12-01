import { gameText } from '@werewolf/protocol';
import type { NightActionRound, Seat, ToolSpec } from '@werewolf/protocol';
import { isNightBlocked, notifyNightBlocked } from '../night-block';
import { roleData } from '../role-data';
import { seatLabel } from '../text';
import { seatParam } from '../tools';
import type { RoleModule } from '../types';

function huntTool(targets: Seat[], locale?: string): ToolSpec {
  return { name: 'demon_hunter_hunt', title: gameText(locale, '猎魔狩猎'),
    description: gameText(locale, '选择一名其他存活玩家狩猎，或本夜不狩猎。'),
    params: [seatParam('target', gameText(locale, '狩猎目标'), targets, gameText(locale, '本夜不狩猎'))] };
}

export const demonHunter: RoleModule = {
  id: 'demon_hunter', name: '猎魔人', faction: 'good', category: 'god', maxPerGame: 1,
  summary: '从第二夜起可狩猎狼人，选中好人则反噬；免疫毒药。',
  nightPhase: { id: 'demon_hunter', order: 35 },
  tools: ({ seat, seats, rules }) => [huntTool(seats.filter((target) => target !== seat), rules.locale)],
  setup(ctx, seats) {
    for (const seat of seats) roleData(ctx.player(seat), 'demon_hunter').log = [];
  },
  appendix(ctx, seat) {
    const log = roleData(ctx.player(seat), 'demon_hunter').log;
    const locale = ctx.rules.locale;
    return [log.length ? gameText(locale, '你的狩猎记录：{0}。', log.map((entry) => gameText(locale, '第{0}夜 {1}', entry.night,
      entry.target === null ? gameText(locale, '未狩猎') : seatLabel(entry.target, locale))).join('；'))
      : gameText(locale, '你还没有狩猎记录。'),
      gameText(locale, '毒药不能使你出局；从第2夜起可狩猎，选中好人会反噬。')];
  },
  ruleCard(rules) {
    return [gameText(rules.locale, '猎魔人：首夜不能狩猎。从第2夜起，每夜可狩猎一名其他存活玩家，也可跳过。'),
      gameText(rules.locale, '狩猎狼人阵营则目标出局；狩猎好人阵营则猎魔人反噬出局。狩猎及反噬不能被常规守护或解药阻止。'),
      gameText(rules.locale, '猎魔人免疫毒药，但不能免疫狼刀；即使同夜遭到狼刀，仍先完成已选择的狩猎。')];
  },
  resolveNight(ctx, rows) {
    for (const row of rows) {
      if (row.attack.kind !== 'poison' || !ctx.isAlive(row.attack.target) || ctx.player(row.attack.target).role !== 'demon_hunter') continue;
      row.blocked = true;
      row.blockers.push({ target: row.attack.target, kind: 'demon_hunter_immunity', blocks: ['poison'] });
    }
  },
  steps: {
    'night:demon_hunter': {
      run(ctx, step) {
        if (ctx.state.day === 1) return;
        const actors = ctx.seatsOf('demon_hunter').filter((seat) => {
          if (isNightBlocked(ctx, seat)) { notifyNightBlocked(ctx, seat); return false; }
          return ctx.alive().some((target) => target !== seat);
        });
        if (!actors.length) return;
        ctx.ask({ step, actors, tools: (seat) => [huntTool(ctx.alive().filter((target) => target !== seat), ctx.rules.locale)],
          prompt: () => gameText(ctx.rules.locale, '请选择今晚狩猎的其他存活玩家，或本夜不狩猎。'),
          title: gameText(ctx.rules.locale, '第{0}夜 · 猎魔人', ctx.state.day), publicStage: gameText(ctx.rules.locale, '夜晚') });
      },
      decide(ctx, _step, subs) {
        for (const [key, call] of Object.entries(subs)) {
          const seat = Number(key);
          const target = (call.args.target as Seat | null) ?? null;
          const night = ctx.state.night!;
          roleData(ctx.player(seat), 'demon_hunter').log.push({ night: night.n, target });
          const round: NightActionRound = { roundKind: 'demon_hunter', roundId: `night-${night.n}-demon_hunter`,
            actionKind: target === null ? 'skip' : 'skill', actorSeatId: seat, targetSeatId: target };
          if (target === null) {
            ctx.priv([seat], 'demon_hunter.skip', gameText(ctx.rules.locale, '你本夜没有狩猎。'), {}, round);
            night.lines.push(gameText(ctx.rules.locale, '猎魔人（{0}）未狩猎', seatLabel(seat, ctx.rules.locale)));
            continue;
          }
          const wolf = ctx.roleOf(target).faction === 'wolf';
          night.attacks.push({ target: wolf ? target : seat, kind: wolf ? 'hunt' : 'hunt_backfire', by: [seat] });
          ctx.priv([seat], 'demon_hunter.hunt', gameText(ctx.rules.locale, '你选择狩猎{0}。', seatLabel(target, ctx.rules.locale)), { target }, round);
          night.lines.push(gameText(ctx.rules.locale, '猎魔人（{0}）狩猎{1}', seatLabel(seat, ctx.rules.locale), seatLabel(target, ctx.rules.locale)));
        }
      },
      fallback: () => ({ tool: 'demon_hunter_hunt', args: { target: null } }),
    },
  },
};
