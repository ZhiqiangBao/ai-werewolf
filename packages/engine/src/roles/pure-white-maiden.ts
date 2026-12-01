import { gameText } from '@werewolf/protocol';
import { roleData } from '../role-data';
import type { RoleModule } from '../types';
import { inspectionAppendix, inspectionKnowledge, INSPECTION_PRIVACY_RULE } from './inspection';
import { shadowChecks, shadowSteps, shadowTool } from './pure-white-shadow';

export const pureWhiteMaiden: RoleModule = {
  id: 'pure_white_maiden', name: '纯白之女', faction: 'good', category: 'god', maxPerGame: 1,
  summary: '每夜可查验其他玩家，第2夜起查中狼人阵营使目标出局。',
  nightPhase: { id: 'pure_white_maiden', order: 30 },
  tools: (context) => [shadowTool('pure_white', context.seats.filter((seat) => seat !== context.seat), context.rules.locale)],
  setup(ctx, seats) {
    for (const seat of seats) roleData(ctx.player(seat), 'pure_white_maiden').roleChecks = [];
  },
  knowledge: (ctx, seat) => inspectionKnowledge(ctx, seat, shadowChecks(ctx, seat, 'pure_white_maiden')),
  appendix: (ctx, seat) => [gameText(ctx.rules.locale, '你每夜可以查验其他存活玩家，也可跳过；允许重复查验。'),
    gameText(ctx.rules.locale, ctx.state.day <= 1 ? '首夜查验只获知身份表现，不会查杀。' : '从第2夜起，符合你查杀条件的目标当夜出局。'),
    inspectionAppendix(ctx, seat, shadowChecks(ctx, seat, 'pure_white_maiden'))],
  ruleCard: (rules) => [
    gameText(rules.locale, '纯白之女：每夜可查验一名其他存活玩家的身份表现，也可跳过；允许重复查验。'),
    gameText(rules.locale, INSPECTION_PRIVACY_RULE),
    gameText(rules.locale, '首夜只查验；从第2夜起，查验真实阵营为狼人的目标时，该目标当夜出局。守护和解药不能阻止查杀。'),
  ],
  steps: shadowSteps({ id: 'pure_white_maiden', event: 'pure_white', name: '纯白之女',
    canTarget: () => true, kills: (ctx, target) => ctx.roleOf(target).faction === 'wolf' }),
};
