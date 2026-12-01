import { gameText } from '@werewolf/protocol';
import type { NightActionRound, Seat, ToolSpec } from '@werewolf/protocol';
import { seatParam } from '../tools';
import { seatLabel } from '../text';
import type { RoleModule } from '../types';

function chooseTool(seats: Seat[], locale?: string): ToolSpec {
  return {
    name: 'admirer_choose',
    title: gameText(locale, '选择暗恋对象'),
    description: gameText(locale, '选择一名其他存活玩家暗恋。'),
    params: [seatParam('targetSeat', gameText(locale, '暗恋对象'), seats)],
  };
}
export const admirer: RoleModule = {
  id: 'admirer',
  name: '暗恋者',
  faction: 'good',
  category: 'god',
  maxPerGame: 1,
  inspectAs: 'good',
  summary: '首夜暗恋一名其他玩家，胜负归属随暗恋对象变化。',
  nightPhase: { id: 'admirer', order: 2 },
  tools: ({ seat, seats, rules }) => [chooseTool(seats.filter((target) => target !== seat), rules.locale)],
  appendix(ctx, seat) {
    return [ctx.state.admirer?.seat === seat ? gameText(ctx.rules.locale, '你的暗恋对象是{0}。', seatLabel(ctx.state.admirer.target, ctx.rules.locale))
      : gameText(ctx.rules.locale, '首夜选择一名其他存活玩家暗恋。')];
  },
  ruleCard: (rules) => [gameText(rules.locale, '暗恋者：首夜选择一名其他存活玩家暗恋，只有本人知道目标；对象出局时不会殉情。'),
    gameText(rules.locale, '暗恋者的胜负归属随对象的最终阵营变化；若对象属于第三方，暗恋者也属于第三方并计入存活人数。')],
  steps: {
    'night:admirer': {
      run(ctx, step) {
        if (ctx.state.day !== 1) return;
        const actors = ctx.seatsOf('admirer').filter((seat) => ctx.alive().some((target) => target !== seat));
        if (!actors.length) return;
        ctx.ask({
          step,
          actors,
          tools: (seat) => [chooseTool(ctx.alive().filter((target) => target !== seat), ctx.rules.locale)],
          prompt: () => gameText(ctx.rules.locale, '请选择一名其他存活玩家暗恋。'),
          title: gameText(ctx.rules.locale, '第1夜 · 暗恋者'),
          publicStage: gameText(ctx.rules.locale, '夜晚'),
        });
      },
      decide(ctx, _step, subs) {
        for (const [raw, call] of Object.entries(subs)) {
          const actor = Number(raw);
          const target = call.args.targetSeat as Seat;
          ctx.state.admirer = { seat: actor, target };
          const round: NightActionRound = {
            roundKind: 'admirer',
            roundId: `night-${ctx.state.day}-admirer`,
            actionKind: 'skill',
            actorSeatId: actor,
            targetSeatId: target,
          };
          ctx.priv([actor], 'admirer.target',
            gameText(ctx.rules.locale, '你的暗恋对象是{0}。', seatLabel(target, ctx.rules.locale)),
            { target }, round);
          ctx.state.night!.lines.push(gameText(ctx.rules.locale, '暗恋者（{0}）暗恋{1}', seatLabel(actor, ctx.rules.locale), seatLabel(target, ctx.rules.locale)));
        }
      },
      fallback(ctx, _step, seat) {
        const target = ctx.alive().find((candidate) => candidate !== seat);
        return { tool: 'admirer_choose', args: { targetSeat: target } };
      },
    },
  },
};
