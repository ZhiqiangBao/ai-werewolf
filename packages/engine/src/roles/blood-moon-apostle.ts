import { gameText } from '@werewolf/protocol';
import type { Seat } from '@werewolf/protocol';
import { evaluateWin } from '../flow/win';
import { roleData } from '../role-data';
import { seatLabel } from '../text';
import type { RoleModule } from '../types';
import { werewolf } from './werewolf';

export const bloodMoonApostle: RoleModule = {
  id: 'blood_moon_apostle', name: '赤月使徒', faction: 'wolf', category: 'wolf', maxPerGame: 1,
  inspectAs: 'wolf', wolfTeam: true, canExplode: true,
  summary: '参与狼队行动；自爆封印下一夜神职主动技能，末狼被放逐可延至天亮出局。',
  nightPhase: werewolf.nightPhase,
  tools: werewolf.tools,
  setup(ctx, seats) {
    for (const seat of seats) roleData(ctx.player(seat), 'blood_moon_apostle').deferUsed = false;
    if (!ctx.events.some((event) => event.type === 'wolf.team')) werewolf.setup?.(ctx, seats);
  },
  appendix(ctx, seat) {
    return [...(werewolf.appendix?.(ctx, seat) ?? []),
      roleData(ctx.player(seat), 'blood_moon_apostle').deferUsed
        ? gameText(ctx.rules.locale, '你的延后放逐机会已经使用。')
        : gameText(ctx.rules.locale, '你是最后一名存活狼人阵营成员时，首次被放逐可延至次日天亮出局。'),
      gameText(ctx.rules.locale, '自爆或触发延后放逐会封印紧接着的夜晚的好人神职主动技能。')];
  },
  ruleCard(rules) {
    return [gameText(rules.locale, '赤月使徒：参与狼队密谈、落刀和自爆；自爆时亮出身份，封印紧接着的夜晚所有好人神职主动技能。'),
      gameText(rules.locale, '被封印的神职当夜不能发动主动技能，女巫不会收到刀口信息；被动能力不受影响，狼队照常落刀。封印仅持续该夜。'),
      gameText(rules.locale, '赤月使徒是唯一存活狼人阵营成员时，首次被投票放逐会亮出身份但暂不出局，封印紧接着的夜晚并正常落刀；次日天亮先结算夜间出局与胜负，胜负未分才正式放逐赤月使徒。')];
  },
  beforeExile(ctx, seat) {
    const data = roleData(ctx.player(seat), 'blood_moon_apostle');
    const wolves = ctx.alive().filter((other) => ctx.roleOf(other).faction === 'wolf');
    if (data.deferUsed || wolves.length !== 1 || wolves[0] !== seat) return false;
    data.deferUsed = true;
    const player = ctx.player(seat);
    player.revealed = true;
    player.revealedAs = 'blood_moon_apostle';
    const resolveOnDay = ctx.state.day + 1;
    ctx.state.sealedGodsNight = resolveOnDay;
    ctx.state.deferredExile = { seat, resolveOnDay };
    ctx.state.agenda = ctx.state.agenda.filter((step) => !step.cancelOnExplode);
    ctx.pub('blood_moon.defer', gameText(ctx.rules.locale, '赤月使徒（{0}）延后至次日天亮出局，今夜神职主动技能被封印。', seatLabel(seat, ctx.rules.locale)),
      { seat, role: 'blood_moon_apostle', resolveOnDay });
    return true;
  },
  steps: {
    'blood_moon.exile_resolve': {
      run(ctx) {
        const deferred = ctx.state.deferredExile;
        if (!deferred || deferred.resolveOnDay !== ctx.state.day) return;
        ctx.state.deferredExile = null;
        const winner = evaluateWin(ctx);
        if (winner) { ctx.pushFront({ type: 'win.check' }); return; }
        if (!ctx.isAlive(deferred.seat)) return;
        const batch = ctx.newBatch();
        ctx.kill(deferred.seat, { via: 'exile', causes: ['exile'], batch });
        ctx.pub('exile', gameText(ctx.rules.locale, '赤月使徒（{0}）延后放逐出局。', seatLabel(deferred.seat, ctx.rules.locale)),
          { seat: deferred.seat, role: 'blood_moon_apostle', roleName: gameText(ctx.rules.locale, '赤月使徒') });
        ctx.pushFront({ type: 'deaths.batch', batch, mode: 'standard' });
      },
    },
  },
};
