import { gameText } from '@werewolf/protocol';
import { roleData } from '../role-data';
import type { RoleModule } from '../types';
import { inspectionAppendix, inspectionKnowledge, INSPECTION_PRIVACY_RULE } from './inspection';
import { shadowChecks, shadowSteps, shadowTool } from './pure-white-shadow';
import { werewolf } from './werewolf';

export const wolfWitch: RoleModule = {
  id: 'wolf_witch', name: '狼巫', faction: 'wolf', category: 'wolf', maxPerGame: 1,
  inspectAs: 'wolf', wolfTeam: true, canExplode: true,
  summary: '参与狼队行动；每夜可查验非狼队玩家，第2夜起查中纯白之女使其出局。',
  nightPhase: { id: 'wolf_witch', order: 28 },
  nightPhases: [{ id: 'werewolf', order: 20, name: '狼人', shared: true }],
  tools: (context) => [...werewolf.tools!(context), shadowTool('wolf_witch', context.seats.filter((seat) => seat !== context.seat), context.rules.locale)],
  setup(ctx, seats) {
    for (const seat of seats) roleData(ctx.player(seat), 'wolf_witch').roleChecks = [];
    if (!ctx.rules.roles.includes('werewolf') && !ctx.events.some((entry) => entry.type === 'wolf.team')) werewolf.setup?.(ctx, seats);
  },
  knowledge: (ctx, seat) => inspectionKnowledge(ctx, seat, shadowChecks(ctx, seat, 'wolf_witch')),
  appendix: (ctx, seat) => [...(werewolf.appendix?.(ctx, seat) ?? []), gameText(ctx.rules.locale, '你每夜可以查验其他存活的非狼队玩家，也可跳过；允许重复查验。'),
    gameText(ctx.rules.locale, ctx.state.day <= 1 ? '首夜查验只获知身份表现，不会查杀。' : '从第2夜起，符合你查杀条件的目标当夜出局。'),
    inspectionAppendix(ctx, seat, shadowChecks(ctx, seat, 'wolf_witch'))],
  ruleCard: (rules) => [
    gameText(rules.locale, '狼巫：参与狼队密谈、落刀和自爆。每夜可查验一名非狼队的其他存活玩家的身份表现，也可跳过；允许重复查验。'),
    gameText(rules.locale, INSPECTION_PRIVACY_RULE),
    gameText(rules.locale, '首夜只查验；从第2夜起，查验真实身份为纯白之女的目标时，该目标当夜出局。守护和解药不能阻止查杀。'),
  ],
  steps: shadowSteps({ id: 'wolf_witch', event: 'wolf_witch', name: '狼巫',
    canTarget: (ctx, target) => !ctx.isWolfTeam(target),
    kills: (ctx, target) => ctx.player(target).role === 'pure_white_maiden' }),
};
