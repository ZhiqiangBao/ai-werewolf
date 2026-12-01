import { gameText } from '@werewolf/protocol';
import { whiteWolfExplodeInterrupt } from '../flow/explode';
import { whiteWolfExplodeTool } from '../tools';
import type { RoleModule } from '../types';
import { werewolf } from './werewolf';

export const whiteWolfKing: RoleModule = {
  id: 'white_wolf_king',
  name: '白狼王',
  faction: 'wolf',
  category: 'wolf',
  maxPerGame: 1,
  inspectAs: 'wolf',
  wolfTeam: true,
  canExplode: true,
  nightPhase: werewolf.nightPhase,
  summary: '参与狼队行动。白天在允许自爆的时机，可以自爆并带走一名其他存活玩家。',
  setup(ctx, seats) {
    if (!ctx.rules.roles.includes('werewolf')) werewolf.setup?.(ctx, seats);
  },
  appendix(ctx, seat) {
    return [
      ...(werewolf.appendix?.(ctx, seat) ?? []),
      gameText(ctx.rules.locale, '若本局允许自爆，在合法窗口可选择一名其他存活玩家与自己一同出局，也可以只自爆。被放逐、夜间出局或中枪时不能带人。'),
    ];
  },
  tools(context) {
    const tools = werewolf.tools!(context);
    if (context.rules.values['explode.enabled'] !== true) return tools;
    return [...tools, whiteWolfExplodeTool(context.seats.filter((seat) => seat !== context.seat), context.rules.locale)];
  },
  interrupts: [whiteWolfExplodeInterrupt],
};
